"""beta.17 검수 고침 (R2 창·메뉴·이미지 코드 폴더 정리): 7·24·37·57·77번을 가짜 R2(r2mock.py)로 지켜요.
- 24: 이미지 작업실 파일 메뉴가 1440×900 화면에 다 들어가요 (R2 일곱 줄·그림판 관리·여러 크기·PSD를 작은 메뉴로)
- 57: 흐린 'R2로 배포…'에 마우스를 올리거나 명령 찾기에서 고르면 먼저 할 일을 알려요
- 77: R2 배포·이미지 코드 폴더 정리·프롬프트 찾기 창에 ×가 있고 Esc로 닫혀요. 올리는 중에만 닫기를 막아요. 처음 고른 단추는 '닫기'가 아니에요
- 7: 코드 폴더 정리에서 나중에 WebP·줄이기를 켜면, 이미 올린 그림은 그대로라고 알리고 그림을 다시 넣는 길을 알려 줘요. 다시 넣고 전체·덮어쓰기면 바뀌어요
- 37: 코드 폴더 정리에서도 WebP로 바꾸면 커지는 그림은 원래 형식 그대로 올려요 (확장자 없는 주소)"""
import importlib.util, base64, io, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('r2mock', HERE / 'r2mock.py'); r2mock = importlib.util.module_from_spec(spec); spec.loader.exec_module(r2mock)
URL = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
READY = 'window.__potato && __potato.r2 && __potato.codes && __potato.image'
b64 = lambda b: base64.b64encode(b).decode()


def check(c, what):
    if not c: raise AssertionError(what)
    print('  ok', what)


def save(im, fmt, **kw): b = io.BytesIO(); im.save(b, fmt, **kw); return b.getvalue()
def opened(body): return Image.open(io.BytesIO(body))
def noise(w, h, seed=1):
    import random; r = random.Random(seed); return Image.frombytes('RGB', (w, h), bytes(r.getrandbits(8) for _ in range(w * h * 3)))
def checker(w, h, s=4):
    im = Image.new('RGB', (w, h)); d = ImageDraw.Draw(im)
    for y in range(0, h, s):
        for x in range(0, w, s):
            if ((x // s) + (y // s)) % 2: d.rectangle([x, y, x + s - 1, y + s - 1], fill=(255, 255, 255))
    return im


def main():
    m = r2mock.Mock(); errs = []
    m.put('DP/01.png', save(noise(400, 300, 2), 'PNG'), 'image/png'); m.put('DP/02.png', save(noise(400, 300, 3), 'PNG'), 'image/png')
    pics = [save(noise(1600, 1200, 4), 'PNG'), save(noise(1600, 1200, 5), 'PNG'), save(checker(300, 300), 'PNG')]
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(30000)
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.route('https://**', lambda r: r.abort())
        page.goto(URL); page.wait_for_function(READY); page.click('text="아니요"')
        page.evaluate("window.__poteR2PubFetch = async u => ({ ok: true, blob: async () => new Blob(['x']) })")
        toasts = lambda: page.evaluate("[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')")

        print('24. 파일 메뉴가 한 화면에 들어가요')
        page.click('.mb-item >> text=파일'); r = page.evaluate("(() => { const m = document.querySelector('.menu'); return [m.scrollHeight, m.clientHeight, m.getBoundingClientRect().bottom]; })()")
        check(r[0] <= r[1] and r[2] <= 900, f'이미지 작업실 파일 메뉴가 굴리지 않아도 다 보여요 (내용 {r[0]}px, 보이는 {r[1]}px, 아래 끝 {r[2]})')
        sub = lambda t: (page.hover(f'.menu-more >> text={t}'), page.wait_for_selector('.menu-sub'), page.locator('.menu-sub .menu-item').evaluate_all("l => l.map(x => [x.querySelector('.menu-label').textContent, x.disabled, x.title])"))[-1]
        r2 = sub('R2 (')
        check([x[0] for x in r2] == ['R2에서 그림 가져오기…', 'R2로 배포…', '이미지 코드 폴더 정리… (폴더 나눠 올리기·프롬프트)', 'R2 현황… (바뀐 원본·검수·배포 상태)', 'R2에서 프롬프트가 남은 그림 찾기…', 'R2 배포 프리셋…', 'R2 연결 설정…'], f"R2 일곱 줄은 'R2 ▸' 하나에 모였어요 {[x[0] for x in r2]}")
        print('57. 흐린 명령은 왜 못 쓰는지 알려요')
        dep = next(x for x in r2 if x[0] == 'R2로 배포…')
        check(dep[1] and '먼저 R2에서 그림을 가져와' in dep[2], f"흐린 'R2로 배포…'에 마우스를 올리면 먼저 할 일이 보여요 ({dep[2]})")
        cv = sub('그림판 관리'); check(len(cv) == 5 and '새 빈 그림판…' in [x[0] for x in cv], '그림판 관리 다섯 줄도 작은 메뉴 하나에 모였어요')
        page.keyboard.press('Escape'); page.keyboard.press('Escape'); page.wait_for_selector('.menu', state='detached')
        page.keyboard.press('Control+k'); page.wait_for_selector('.pal-input'); page.keyboard.type('R2로 배포'); page.wait_for_selector('.pal-item')
        t = page.get_attribute('.pal-item.on', 'title') or ''; check(page.is_disabled('.pal-item.on') and '먼저 R2에서 그림을 가져와' in t, f'명령 찾기 줄에도 까닭이 붙어요 ({t})')
        page.keyboard.press('Enter'); page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('먼저 R2에서 그림을 가져와'))")
        check(True, '명령 찾기에서 흐린 명령을 고르면 알림으로 먼저 할 일을 알려요')
        vt = page.evaluate("__potato.cmds().find(c => c.id === 'video.split').title"); page.fill('.pal-input', vt); page.wait_for_selector('.pal-item')
        t = page.locator('.pal-item', has_text=vt).first.get_attribute('title') or ''; check('영상 작업실에서 할 수 있어요' in t, f'다른 작업실 명령은 그 작업실을 알려요 ({t})')
        page.keyboard.press('Escape'); page.wait_for_selector('.pal-dlg', state='detached')

        print('77. R2 창도 ×와 Esc로 닫혀요')
        pf = page.evaluate("""async ([url, b, ak, sk]) => { const v = __potato.r2.vault, p = v.saveProfile({ name: '시험 연결', account: 'acc', bucket: b, endpoint: url, publicUrl: 'https://k7m.kr' }); await v.setSecret(p.id, ak, sk); v.setCurrent(p.id);
          const c = await v.clientOf(p.id); await __potato.r2.ui.importObjects(p.id, await c.listAll('DP/'), { client: c }); return p.id; }""", [m.url, r2mock.BUCKET, r2mock.AK, r2mock.SK])
        head_x = lambda sel: page.locator(f'.dlg:has({sel}) .dlg-head [aria-label="닫기"]').count()
        for cmd, sel in (('r2.meta', '.r2-meta'), ('codes.open', 'div.ic'), ('r2.deploy', '.r2-dep')):
            page.evaluate(f"__potato.run('{cmd}')"); page.wait_for_selector(sel)
            focus = page.evaluate("document.activeElement.textContent.trim()")
            check(head_x(sel) == 1 and focus != '닫기', f"'{cmd}' 창 머리에 ×가 있고, 처음 고른 칸은 '닫기'가 아니에요 ({focus[:20]!r})")
            page.mouse.click(5, 450); page.wait_for_timeout(150); check(page.locator(sel).count() == 1, '창 바깥을 잘못 눌러도 닫히지 않아요')
            page.keyboard.press('Escape'); page.wait_for_selector(sel, state='detached'); check(True, f"'{cmd}' 창이 Esc로 닫혀요")
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep [data-k="dst"]'); page.fill('.r2-dep [data-k=dst]', 'DP9')
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('[data-act=go]')?.textContent.includes('배포 시작')")
        m.slow = 1.2; page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('[data-act=go]')?.textContent === '멈추기'")
        page.keyboard.press('Escape'); page.wait_for_timeout(200); page.click('.dlg:has(.r2-dep) .dlg-head [aria-label="닫기"]'); page.wait_for_timeout(200)
        check(page.locator('.r2-dep').count() == 1 and '올리는 중이에요' in toasts(), '올리는 중에는 Esc·×를 눌러도 닫히지 않고 멈추기를 먼저 누르라고 알려요')
        m.slow = 0; page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        page.keyboard.press('Escape'); page.wait_for_selector('.r2-dep', state='detached'); check(True, '다 올린 뒤에는 Esc로 닫혀요')

        print('7·37. 코드 폴더 정리: 나중에 WebP·줄이기를 켜면')
        page.evaluate("__potato.settings.set('r2Prep', null)")
        prompt = "-형식: `![](https://k7m.kr/CW/{상황})`상황코드=2자리 숫자\n## {상황}코드분류\n01=무표정, 02=웃음, 03=부끄,\n-코드범위고정:01~03"
        opener = f"window.__codes = __potato.codes.ui.codesDialog({json.dumps({'pf': pf, 'dir': 'CW'})})"
        tab = lambda k: page.click(f'.ic-step[data-tab="{k}"]')
        add = lambda: page.evaluate("""L => { __codes.addSources(L.map((b, i) => __codes.srcOfFile({ file: new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], '0' + (i + 1) + '.png', { type: 'image/png' }), dir: '' }))); }""", [b64(p) for p in pics])
        plan = lambda: (page.click('.ic [data-act="plan"]'), page.wait_for_selector('.ic [data-act="back"]'))
        page.evaluate(opener); page.wait_for_selector('div.ic')
        page.fill('.ic [data-k="paste"]', prompt); page.click('.ic [data-act="read"]'); page.wait_for_selector('.ic-arow[data-asset="부끄"]')
        page.click('.ic [data-act="confirm"]'); page.click('.dlg-foot .btn.primary >> text="확정"'); page.wait_for_function("!__potato.codes.core.pending(__codes.table()).length")
        add(); tab('up'); plan(); page.click('.ic [data-act="go"]'); page.wait_for_selector('.ic-done')
        keys = m.keys('CW/'); check(len(keys) == 3 and all(opened(m.objs[k]['body']).format == 'PNG' for k in keys), f'1회차: PNG 그대로 3장 올렸어요 {keys}')
        page.keyboard.press('Escape'); page.wait_for_selector('div.ic', state='detached')
        page.evaluate(opener); page.wait_for_selector('div.ic'); tab('up')
        page.select_option('.ic [data-k="prepTo"]', 'webp'); page.wait_for_selector('.ic [data-k="prepQ"]'); page.select_option('.ic [data-k="prepMax"]', '1024')
        note = page.inner_text('.ic [data-k="oldPrep"]'); check('이미 올린 에셋 3개는 R2에 올린 그대로' in note and '다시 넣고' in note and page.locator('.ic [data-act="toFiles"]').count() == 1, f'준비 값을 바꾸면 이미 올린 그림은 그대로라고, 그림을 다시 넣으라고 알려요 ({note})')
        plan(); st = page.inner_text('.ic .r2-status[role=status]'); check('이미 올린 에셋 3개' in st, f"'바뀐 것만'으로 보면 0줄이 아니라 까닭을 알려요 ({st})")
        page.click('.ic [data-act="back"]'); page.select_option('.ic [data-k="only"]', 'all'); plan()
        whys = page.locator('.ic-rows .r2-rowi[data-to] .r2-rw').all_inner_texts(); check(len(whys) == 3 and all('그림을 다시 넣어 주세요' in w for w in whys), f"'전체'로 보면 건너뛰는 줄마다 까닭을 적어요 {whys[:1]}")
        page.click('.ic [data-act="back"]'); page.click('.ic [data-act="toFiles"]'); page.wait_for_selector('.ic [data-act="pickFiles"]'); add(); tab('up')
        check('다시 넣었어요' in page.inner_text('.ic [data-k="oldPrep"]'), "그림을 다시 넣으면 '전체'와 '덮어쓰기'를 고르라고 알려요")
        page.select_option('.ic [data-k="only"]', 'all'); page.select_option('.ic [data-k="clash"]', 'over'); plan()
        check('올리기 시작 (3개)' in page.inner_text('.ic [data-act="go"]'), '다시 넣은 3장은 덮어써서 다시 올려요')
        page.click('.ic [data-act="go"]'); page.click('.dlg-foot .btn.danger'); page.wait_for_selector('.ic-done')
        o = m.objs; a1, a3 = o[keys[0]]['body'], o[keys[2]]['body']
        check(opened(a1).format == 'WEBP' and opened(a1).size == (1024, 768) and opened(o[keys[1]]['body']).format == 'WEBP', '덮어쓴 그림은 WebP로, 긴 쪽 1024로 바뀌었어요')
        check(a3 == pics[2] and '오히려 커져서' in page.inner_text(f'.ic-rows .r2-rowi[data-to="{keys[2]}"]'), 'WebP로 바꾸면 커지는 작은 그림은 원래 PNG 그대로 올리고 줄에 적어요 (검수 37)')
        tab('up'); page.click('.ic [data-act="back"]') if page.locator('.ic [data-act="back"]').count() else None
        check(page.locator('.ic [data-k="oldPrep"]').count() == 0, '지금 준비 값으로 다 올린 뒤에는 알림이 사라져요')
        page.keyboard.press('Escape'); page.wait_for_selector('div.ic', state='detached')
        check(not errs, f'화면 오류 없음 {errs[:3]}')
        br.close()
    m.close(); print('검수 7·24·37·57·77 (R2 창·메뉴·코드 폴더 정리) 시험 통과')


if __name__ == '__main__':
    try: main()
    except Exception as e: print('실패:', e); sys.exit(1)
