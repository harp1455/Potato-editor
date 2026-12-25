# 베타 17 검수 고침 3차 (제미나이 키·설정·백업): 2차 검증에서 남은 것
#   1) 설정 백업은 키를 어디에 둘지('이 창에만 기억'·'이 브라우저에 저장')와 금고의 옛 키를 지울 표시를 옮기지 않아요.
#      다른 PC의 백업(예전 판이 그 값을 넣은 백업까지)을 되살려도 이 창에만 두던 키가 브라우저에 적히지 않고, 저장해 둔 키도 지워지지 않아요
#   2) 백업 되살리기는 이번 실행에서 바꾼 설정(글 모델 등)도 백업 값으로 바꿔요. 자주 바뀌는 화면 자리 값만 이번에 바꿨으면 그대로 둬요
#   3) 설정 칸이 꽉 찬 채 '이 브라우저에 저장'으로 키를 넣으면, 키는 다시 열면 없어진다고 사실대로 알려요 (키 칸 안내·알림)
#   4) 설치판 닫기(검수 122): 저장하는 동안 '저장하고 닫는 중이에요'를 보여 줘요
#   python3 -I tests/b18_aic.py [번호…]
import base64, io, json, os, sys, tempfile, zipfile
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = os.environ.get('POTE_PAGE') or 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')   # POTE_PAGE: 고치기 전 판과 견줄 때
TMP = tempfile.mkdtemp()
SPY = os.path.join(TMP, 'spy.html'); open(SPY, 'w').write('<!doctype html><title>spy</title>')   # 이 컴퓨터에서 파일로 연 다른 HTML 파일
P = lambda page, js, a=None: page.evaluate(js, a)
READY = "window.__potato && __potato.models && __potato.models.key && __potato.store && __potato.backup && __potato.files"
LS = "JSON.parse(localStorage.getItem('pote.settings') || '{}')"
DLG = '.dlg[aria-label="설정도 되살릴까요?"]'
ZIP = """async () => { const z = await __potato.backup.backupZip([], null, false, { settings: 'settings' }), u8 = new Uint8Array(await z.blob.arrayBuffer()); let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(s); }"""
FILL = "(() => { let i = 0; for (const n of [262144, 32768, 4096, 512, 64, 8]) { const s = 'x'.repeat(n); try { for (; i < 2000; i++) localStorage.setItem('남의칸' + i, s); } catch (_) { } } return i; })()"
FAIL = []
toasts = lambda page: ' | '.join(P(page, "[...document.querySelectorAll('.toast')].map(t => t.innerText)"))
wait_toast = lambda page, t: page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.innerText.includes(t))", arg=t)
clear = lambda page: P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")


def ok(c, what, *more):
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:500] for m in more]), flush=True)
    if not c: FAIL.append(what)


class App:   # 프로필 하나 = PC 하나
    def __init__(self, br, init=None):
        self.ctx = br.new_context(viewport={'width': 1440, 'height': 900}); self.errs = []; self.first = True
        self.ctx.route('https://**', lambda r: r.abort())
        if init: self.ctx.add_init_script(init)

    def open(self):
        page = self.ctx.new_page(); page.set_default_timeout(20000); page.on('pageerror', lambda e: self.errs.append(str(e)))
        page.goto(PAGE)
        if self.first: page.click('text="예"'); self.first = False
        page.wait_for_function(READY); page.wait_for_timeout(300)
        return page

    def reload(self, page): page.reload(); page.wait_for_function(READY); page.wait_for_timeout(300)

    def spy(self):   # 다른 HTML 파일이 이 브라우저 저장 칸에서 읽을 수 있는 것
        q = self.ctx.new_page(); q.goto('file://' + SPY); t = q.evaluate("JSON.stringify(localStorage)"); q.close(); return t

    def close(self):
        ok(not self.errs, '화면 오류 없음', self.errs[:3]); self.ctx.close()


def restore(page, zp, expect=True):   # '백업 들여오기'로 설정만 든 ZIP을 열고 되살리기
    clear(page)
    with page.expect_file_chooser() as fc: P(page, "__potato.run('file.restore')")
    fc.value.set_files(zp)
    if not expect: wait_toast(page, '바꿀 것이 없어요'); return toasts(page)
    page.wait_for_selector(DLG); q = page.inner_text(DLG)
    page.click(DLG + ' .dlg-foot >> text=되살리기'); wait_toast(page, '설정을 되살렸어요'); page.wait_for_timeout(500)
    return q


def legacy(src, name, **extra):   # 예전 판(1·2차 고침)이 만든 백업처럼 settings.json에 값을 더 넣은 ZIP
    buf = io.BytesIO()
    with zipfile.ZipFile(src) as zi, zipfile.ZipFile(buf, 'w') as zo:
        for it in zi.infolist():
            b = zi.read(it.filename)
            if it.filename == 'pote-settings/settings.json': j = json.loads(b); j['settings'].update(extra); b = json.dumps(j, ensure_ascii=False).encode()
            zo.writestr(it.filename, b)
    p = os.path.join(TMP, name); open(p, 'wb').write(buf.getvalue()); return p


def s1(br):
    print('1. 설정 백업은 키를 어디에 둘지 옮기지 않아요')
    app = App(br); A = app.open()
    P(A, "__potato.models.key.setKeep('tab')"); P(A, "__potato.models.key.setKeep('save')")
    P(A, "() => { const S = __potato.settings; S.set('geminiKeyDrop', true); S.set('theme', 'light'); }")
    zp = os.path.join(TMP, '포테 설정 A [settings].zip'); open(zp, 'wb').write(base64.b64decode(P(A, ZIP)))
    with zipfile.ZipFile(zp) as z: s = json.loads(z.read('pote-settings/settings.json'))['settings']
    ok(s.get('theme') == 'light' and 'keyKeep' not in s and 'geminiKeyDrop' not in s, "백업에 키 보관 방식과 금고 지울 표시가 없어요", {k: s.get(k) for k in ('theme', 'keyKeep', 'geminiKeyDrop')})
    A.close(); app.close()
    old_save = legacy(zp, '예전 백업 save.zip', keyKeep='save', theme='system')
    old_tab = legacy(zp, '예전 백업 tab.zip', keyKeep='tab', geminiKeyDrop=True, theme='system')

    # '이 창에만 기억'인 PC
    K = 'AIzaSyTABONLY' + 'm' * 26
    app = App(br); B = app.open()
    P(B, "__potato.models.key.setKeep('tab')"); app.reload(B); P(B, "k => __potato.models.key.setKey(k)", K)
    ok(P(B, "__potato.models.key.keepMode()") == 'tab' and K not in app.spy(), '되살리기 전: 이 창에만 기억하고 브라우저 저장 칸에는 키가 없어요')
    for zz, nm in ((zp, '다른 PC의 백업'), (old_save, "예전 판이 '이 브라우저에 저장'을 넣은 백업")):
        restore(B, zz)
        st = P(B, LS)
        ok(P(B, "__potato.models.key.keepMode()") == 'tab' and P(B, "__potato.models.key.geminiKey()") == K and st.get('apiKey') != K and K not in app.spy(),
           f"{nm}을 되살려도 '이 창에만 기억' 그대로, 키가 브라우저에 적히지 않아요", P(B, "__potato.models.key.keepMode()"), st.get('apiKey'))
        ok(P(B, "__potato.settings.get('theme')") == ('light' if zz == zp else 'system') and not st.get('geminiKeyDrop'), f'{nm}: 다른 설정은 되살리고, 금고 지울 표시는 따라오지 않아요', st.get('theme'), st.get('geminiKeyDrop'))
    B.close(); app.close()

    # '이 브라우저에 저장'인 PC에 예전 판의 'tab' 백업
    K2 = 'AIzaSySAVED' + 'n' * 28
    app = App(br); C = app.open(); P(C, "k => __potato.models.key.setKey(k)", K2)
    ok(P(C, LS).get('apiKey') == K2, '되살리기 전: 키를 이 브라우저에 저장해 두었어요')
    restore(C, old_tab)
    ok(P(C, "__potato.models.key.keepMode()") == 'save' and P(C, LS).get('apiKey') == K2 and not P(C, LS).get('geminiKeyDrop'), "예전 판의 '이 창에만 기억' 백업을 되살려도 저장해 둔 키가 지워지지 않아요", P(C, LS).get('apiKey'))
    app.reload(C)
    ok(P(C, "__potato.models.key.geminiKey()") == K2 and P(C, "__potato.settings.get('theme')") == 'system', '다시 열어도 키가 그대로고, 다른 설정은 되살아났어요')
    C.close(); app.close()


def s2(br):
    print('2. 백업 되살리기는 이번 실행에서 바꾼 설정도 바꿔요')
    app = App(br); A = app.open()
    P(A, "() => { const S = __potato.settings; S.set('textModel', 'gemini-test-model'); S.set('theme', 'light'); S.set('hints', false); S.set('newW', 1234); }")
    zp = os.path.join(TMP, '포테 설정 A2 [settings].zip'); open(zp, 'wb').write(base64.b64decode(P(A, ZIP)))
    A.close(); app.close()
    app = App(br); B = app.open()
    P(B, "() => { const S = __potato.settings; S.set('textModel', 'gemini-3.6-flash'); S.set('hints', true); S.set('newW', 777); }")
    restore(B, zp)
    r = P(B, "({ t: __potato.settings.get('textModel'), th: __potato.settings.get('theme'), h: __potato.settings.get('hints'), w: __potato.settings.get('newW') })")
    ok(r['t'] == 'gemini-test-model' and r['th'] == 'light' and r['h'] is False, '이번 실행에서 고른 글 모델·도움말도 백업 값으로 바뀌어요', r)
    ok(r['w'] == 777, '자주 바뀌는 화면 자리 값(새 작업 크기)은 이번에 바꿨으면 그대로예요', r)
    ok(P(B, LS).get('textModel') == 'gemini-test-model', '되살린 값이 설정 칸에도 적혀요')
    app.reload(B); ok(P(B, "__potato.settings.get('textModel')") == 'gemini-test-model', '다시 열어도 되살린 글 모델이에요')
    B.close(); app.close()


def s3(br):
    print("3. 설정 칸이 꽉 찬 채 '이 브라우저에 저장'으로 키를 넣으면")
    app = App(br); A = app.open()
    ok(P(A, FILL) > 0, '다른 HTML 파일이 남긴 것처럼 설정 칸을 채웠어요')
    P(A, "__potato.run('app.settings')"); A.click('.set-tab >> text=AI와 API'); A.wait_for_selector('.key-place')
    K = 'AIzaSyFULLLL' + 'q' * 27
    inp = A.locator('input[aria-label="API 키"]'); inp.fill(K); inp.press('Tab')
    A.wait_for_function("document.querySelector('.key-place').textContent.includes('꽉 차서')")
    note = A.inner_text('.key-place')
    ok('설정 칸이 꽉 차서 키를 저장하지 못했어요' in note and '다시 넣어야 해요' in note, '키 칸 아래에 키를 저장하지 못했다고 알려요', note)
    wait_toast(A, '설정 칸이 꽉 차서 설정을 그곳에 적지 못했어요'); t = toasts(A)
    ok('다만 제미나이 키는 그곳에 적지 않아서, 다시 켜면 키를 다시 넣어야 해요' in t, '꽉 찼다는 알림도 키는 다시 넣어야 한다고 말해요', t)
    P(A, "__potato.settings.set('theme', 'light')"); P(A, "__potato.settings.flush()"); A.wait_for_timeout(500)
    app.reload(A)
    ok(P(A, "__potato.settings.get('theme')") == 'light' and P(A, "__potato.models.key.geminiKey()") != K, '다시 열면 다른 설정은 그대로고, 키는 알린 대로 없어요')
    # 칸을 비우고 키를 다시 넣으면 저장하고, 안내도 원래대로
    P(A, "(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('남의칸')) localStorage.removeItem(k); })()")
    P(A, "__potato.run('app.settings')"); A.click('.set-tab >> text=AI와 API'); A.wait_for_selector('.key-place')
    inp = A.locator('input[aria-label="API 키"]'); inp.fill(K); inp.press('Tab')
    A.wait_for_function("k => JSON.parse(localStorage.getItem('pote.settings') || '{}').apiKey === k", arg=K)
    note = A.inner_text('.key-place'); ok('꽉 차서' not in note and '이 브라우저(크롬 등) 안에 저장되고' in note, '칸을 비운 뒤에는 키를 저장하고 안내도 원래대로예요', note)
    A.close(); app.close()
    # 꽉 차도 키가 없으면 알림에 키 말을 넣지 않아요
    app = App(br); B = app.open(); P(B, FILL); P(B, "__potato.settings.set('swatches', Array.from({ length: 50 }, (_, i) => '#0000' + String(i).padStart(2, '0')))"); wait_toast(B, '설정 칸이 꽉 차서')
    ok('제미나이 키' not in toasts(B), '키가 없으면 꽉 찼다는 알림에 키 말이 없어요', toasts(B))
    B.close(); app.close()


def s4(br):
    print("4. 설치판 닫기: 저장하는 동안 알려요 (검수 122)")
    STUB = """window.__log = []; window.__fns = {}; window.__TAURI__ = { core: { invoke: async (c, a) => { __log.push(c); return null; } }, event: { listen: async (n, f) => { __fns[n] = f; return () => {}; } } };"""
    app = App(br, STUB); A = app.open()
    A.wait_for_function("__log.includes('close_guard') && !!__fns['pote-before-close']")
    P(A, "__potato.settings.set('theme', 'light')")
    P(A, "__fns['pote-before-close']()")
    wait_toast(A, '저장하고 닫는 중이에요'); ok(True, "닫기를 누르면 '저장하고 닫는 중이에요'가 떠요")
    A.wait_for_function("__log[__log.length - 1] === 'close_ready'"); ok(True, "저장을 마친 뒤 'close_ready'를 불러요")
    A.close(); app.close()


with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    for i, f in enumerate([s1, s2, s3, s4], 1):
        if len(sys.argv) > 1 and str(i) not in sys.argv[1:]: continue
        try: f(br)
        except Exception as e: ok(False, f'{f.__name__} 멈춤', repr(e)[:600])
    br.close()
if FAIL: print('틀린 것:', FAIL); sys.exit(1)
print('b18_aic ok')
