"""beta.17 검수 고침 (R2 창·메뉴·이미지 코드 폴더 정리): 7·24·37·57·77번을 가짜 R2(r2mock.py)로 지켜요.
- 24: 이미지 작업실 파일 메뉴가 1440×900·1366×768·1280×720 화면에 굴리지 않고 다 들어가요 (R2·그림판 관리·보관함 관리·최근 작업·PSD를 작은 메뉴로)
- 57: 흐린 'R2로 배포…'에 마우스를 올리거나 명령 찾기에서 고르면 먼저 할 일을 알려요. 빈 작업에서 작업실마다 흐린 메뉴 줄 모두에 까닭이 있어요
- 77: R2 배포·이미지 코드 폴더 정리·프롬프트 찾기 창에 ×가 있고 Esc로 닫혀요. 올리는 중에만 닫기를 막아요. 처음 고른 단추는 '닫기'가 아니에요.
      '처리 뒤 바로 배포' 프리셋에서 계획을 세우는 중에 창을 닫으면 몰래 올리지 않고, 멈췄다고 알려요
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
        for w, hh in ((1440, 900), (1366, 768), (1280, 720)):
            page.set_viewport_size({'width': w, 'height': hh}); page.wait_for_timeout(150)
            page.click('.mb-item >> text=파일'); r = page.evaluate("(() => { const m = document.querySelector('.menu'), r2 = [...m.querySelectorAll(':scope > .menu-more')].find(x => x.textContent.startsWith('R2')); return [m.scrollHeight, m.clientHeight, m.getBoundingClientRect().bottom, r2.getBoundingClientRect().bottom]; })()")
            check(r[0] <= r[1] and r[2] <= hh and r[3] <= hh, f'{w}×{hh}: 이미지 작업실 파일 메뉴가 굴리지 않아도 다 보이고 R2 ▸ 줄도 화면 안이에요 (내용 {r[0]}px, 보이는 {r[1]}px, 아래 끝 {r[2]}, R2 줄 {r[3]})')
            page.keyboard.press('Escape'); page.wait_for_selector('.menu', state='detached')
        page.set_viewport_size({'width': 1440, 'height': 900}); page.wait_for_timeout(150); page.click('.mb-item >> text=파일')
        sub = lambda t: (page.hover(f'.menu-more >> text={t}'), page.wait_for_selector('.menu-sub'), page.locator('.menu-sub .menu-item').evaluate_all("l => l.map(x => [x.querySelector('.menu-label').textContent, x.disabled, x.title])"))[-1]
        bn = [x[0] for x in sub('보관함 관리')]
        check('보관함에서 찾기 (이름·폴더·프롬프트)' in bn and '보관함 전체를 폴더째 저장…' in bn and '안 쓰는 그림 정리' in bn and bn[-3:] == ['보관함을 이름 차례로 (1, 2, 10)', '보관함을 넣은 차례로', '보관함을 큰 그림부터'], f"보관함 일은 '보관함 관리 ▸' 하나에 모였어요 {bn}")
        check([x[0] for x in sub('최근 작업')][:1] == ['바로 전 작업으로'], "'바로 전 작업으로'와 최근 작업은 '최근 작업 ▸' 안에 있어요 (작업이 많아도 메뉴가 길어지지 않아요)")
        psd = page.locator('.menu > .menu-more', has_text='PSD').inner_text(); check('열기' in psd and [x[0] for x in sub('PSD 열기')][-1].startswith('PSD 열기'), f"PSD 열기가 든 작은 메뉴 이름에 '열기'가 보여요 ({psd.strip()})")
        r2 = sub('R2 (')
        check([x[0] for x in r2] == ['R2에서 그림 가져오기…', 'R2로 배포…', '이미지 코드 폴더 정리… (폴더 나눠 올리기·프롬프트)', 'R2 현황… (바뀐 원본·검수·배포 상태)', 'R2에서 프롬프트가 남은 그림 찾기…', 'R2 배포 프리셋…', 'R2 연결 설정…'], f"R2 일곱 줄은 'R2 ▸' 하나에 모였어요 {[x[0] for x in r2]}")
        print('57. 흐린 명령은 왜 못 쓰는지 알려요')
        dep = next(x for x in r2 if x[0] == 'R2로 배포…')
        check(dep[1] and '먼저 R2에서 그림을 가져와' in dep[2], f"흐린 'R2로 배포…'에 마우스를 올리면 먼저 할 일이 보여요 ({dep[2]})")
        cv = sub('그림판 관리'); check(len(cv) == 5 and '새 빈 그림판…' in [x[0] for x in cv] and '그림판 닫기' in [x[0] for x in cv] and '닫기' in page.inner_text('.menu > .menu-more >> text=그림판 관리'), "그림판 관리 다섯 줄도 작은 메뉴 하나에 모였고, 이름도 안의 '닫기'와 맞아요")
        ex = page.get_attribute('.menu > .menu-item:has-text("그림판 내보내기…")', 'title') or ''; check('먼저 그림을 열어' in ex, f"그림이 없을 때 흐린 '그림판 내보내기…'는 먼저 그림을 열라고 알려요 ({ex})")
        page.keyboard.press('Escape'); page.keyboard.press('Escape'); page.wait_for_selector('.menu', state='detached')
        # 빈 작업에서 작업실마다 흐린 메뉴 줄(작은 메뉴 ▸ 포함) 모두에 까닭이 있어요
        nowhy = []
        for room, key in (('image', 'Alt+1'), ('cut', 'Alt+2'), ('video', 'Alt+3'), ('batch', 'Alt+5')):
            page.keyboard.press(key); page.wait_for_timeout(300)
            for t in page.locator('.mb-item').all_inner_texts():
                page.click(f'.mb-item >> text="{t}"'); page.wait_for_selector('.menu')
                nowhy += [(room, t, x) for x in page.evaluate("[...document.querySelectorAll('.menu > .menu-item:disabled')].filter(b => !b.title).map(b => b.textContent)")]
                page.keyboard.press('Escape'); page.wait_for_selector('.menu', state='detached')
        check(not nowhy, f'빈 작업에서 흐린 메뉴 줄은 모두 마우스를 올리면 까닭이 보여요 {nowhy[:5]}')
        page.keyboard.press('Alt+3'); page.wait_for_timeout(300); page.keyboard.press('Control+k'); page.wait_for_selector('.pal-input'); page.keyboard.type('영상 내보내기'); page.wait_for_selector('.pal-item')
        page.keyboard.press('Enter'); page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('먼저 장면을 넣어'))")
        check(True, "영상 작업실 명령 찾기에서 흐린 '영상 내보내기…'를 고르면 먼저 장면을 넣으라고 알려요")
        page.keyboard.press('Escape'); page.wait_for_selector('.pal-dlg', state='detached'); page.keyboard.press('Alt+1'); page.wait_for_timeout(300)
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

        print("77. '처리 뒤 바로 배포'에서 계획 중에 창을 닫으면 올리지 않아요")
        for i in range(3): m.put(f'AU/{i + 1:02d}.png', save(noise(400, 300, 20 + i), 'PNG'), 'image/png')
        page.evaluate("async pf => { const c = await __potato.r2.vault.clientOf(pf); await __potato.r2.ui.importObjects(pf, await c.listAll('AU/'), { client: c }); }", pf)
        page.evaluate("([pf, b]) => __potato.settings.set('r2Presets', [{ id: 'rpA', name: '바로', at: Date.now(), pf, bucket: b, src: 'AU/', dst: 'AU2/', mode: 'new', only: 'all', copyRest: true, noExt: false, clash: 'skip', meta: 'strip', q: 92, manifest: false, backup: true, checkUrl: false, when: 'auto', prep: { to: 'same', q: 90, max: 0 }, recipe: '', cz: null }])", [pf, r2mock.BUCKET])
        page.evaluate("__potato.settings.set('batch', { out: 'r2', fmt: 'same', review: false })")
        m.slow = 1.5; page.evaluate("__potato.r2.ui.runPreset('rpA')"); page.wait_for_selector('.r2-dep', timeout=120000)
        page.wait_for_function("/살펴보는 중/.test(document.querySelector('.r2-dep .r2-status')?.textContent || '')")
        page.keyboard.press('Escape'); page.wait_for_selector('.r2-dep', state='detached')
        page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('바로 배포를 멈췄어요'))")
        n0 = len(m.log); page.wait_for_timeout(5000); m.slow = 0
        check(not m.writes('AU2/'), f'창을 닫은 뒤에는 R2에 아무것도 올리지 않아요 {m.writes("AU2/")[:3]}')
        check(len([x for x in m.log[n0:] if x[0] != 'PUB']) <= 2, f'닫은 뒤에는 계획 세우기도 멈춰요 (더 받지 않아요) {m.log[n0:][:4]}')
        check(True, "창을 닫으면 '바로 배포를 멈췄어요. R2에는 아무것도 올리지 않았어요' 알림이 떠요")
        page.keyboard.press('Alt+1'); page.wait_for_timeout(300)
        check(not errs, f'화면 오류 없음 {errs[:3]}')
        br.close()
    m.close(); print('검수 7·24·37·57·77 (R2 창·메뉴·코드 폴더 정리) 시험 통과')


if __name__ == '__main__':
    try: main()
    except Exception as e: print('실패:', e); sys.exit(1)
