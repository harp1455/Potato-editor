# 베타 17 검수 묶음 8: 흰칠 내 흰칠 모델·AI 팩·설정 저장·백업
#   1) 검수 9   HTML판 탭 두 개: 다른 탭이 넣은 모델을 이 탭이 옛 기록으로 덮지 않아요. 기록이 덮여도 모델 파일은 지우지 않고 되살려요
#   2) 검수 30  여러 개 넣기에서 크기가 같은 모양 모델 둘: 이름으로 가리거나 물어보고, 넣지 않은 파일과 바뀐 파일을 알려요
#   3) 검수 53·54  팩 없이 세 개 넣기: 'AI 팩 넣기' 창은 한 번만, 닫으면 넣지 않았다고 알려요. 받은 팩 파일을 ZIP 하나로 놓아도 받아요
#   4) 검수 55  설정 칸이 꽉 차도: 한 벌 더 적어 둔 것으로 다시 켜도 설정이 그대로, 알림은 되풀이하지 않고 '설정 칸 보기'로 비워요
#   5) 검수 122 설치판 닫기: 닫기 전에 설정(두 곳)·작업 저장을 다 끝낸 뒤 'close_ready'를 불러요
#   6) 검수 15  모든 작업 백업에 설정·코드 표·내 꾸밈·내 흰칠 모델이 들어가고 비밀(제미나이 키)은 빠져요. 새 프로필에서 되살려요
#   7) 검수 79·86·87  흰칠 넓히기·흐리게는 '가리기' 묶음에 이미지·컷에서만, 설정 > AI 팩의 이름 정리
#   8) 2차 검증에서 남은 것: 사용법 '새로 생긴 것'의 자세히가 모두 제자리로(86), 백업 알림 조사·넣은 것만 말하기, 설정만 든 ZIP을
#      같은 PC에 들여오면 바꿀 것이 없다고 알리기, 설정 칸 보기의 크기 단위, 설정 한 벌 더에 제미나이 키를 적지 않기
#   python3 -I tests/b18_g8.py [번호…]
import base64, importlib.util, os, re, sys, tempfile
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('samples', os.path.join(HERE, 'samples.py')); samples = importlib.util.module_from_spec(spec); spec.loader.exec_module(samples)
PAGE = os.environ.get('POTE_PAGE') or 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')   # POTE_PAGE: 고치기 전 판과 견줄 때
TMP = tempfile.mkdtemp()
BLANK = os.path.join(TMP, 'blank.html'); open(BLANK, 'w').write('<!doctype html><title>blank</title>')
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []


def ok(c, what, *more):
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:500] for m in more]), flush=True)
    if not c: FAIL.append(what)


def varint(n):
    o = b''
    while True:
        b = n & 127; n >>= 7; o += bytes([b | (128 if n else 0)])
        if not n: return o


ld = lambda f, b: varint(f * 8 + 2) + varint(len(b)) + b
def onnx(kind, meta=(), pad=50):   # 머리만 흉내 낸 ONNX (흉내 일꾼이 FAKE:…로 결과 모양을 골라요)
    return b'\x08\x09' + ld(2, ('FAKE:' + kind).encode()) + ld(7, b'\x0a\x01x' * pad) + ld(8, b'\x08\x14') + b''.join(ld(14, ld(1, k.encode()) + ld(2, v.encode())) for k, v in meta)


DETN = ('names', "{0: 'nipple_f', 1: 'penis', 2: 'pussy'}")
SEGN = ('names', "{0: 'anus', 1: 'nipple', 2: 'penis', 3: 'vagina', 4: 'female face', 5: 'male face', 6: 'pubic hair'}")
DET = onnx('det', [DETN, ('imgsz', '[640, 640]')]); SEG = onnx('seg', [SEGN, ('imgsz', '[640, 640]')]); SEGM = onnx('seg', [SEGN, ('imgsz', '[1280, 1280]')])
PUT = "(async ids => { const P = __potato.packs; for (const f of P.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(%s)"
PACKS = "['czWasm', 'czM_deep', 'czM_deepn', 'czM_segN', 'czM_segM', 'czM_samE', 'czM_samD']"
FAKE = """(() => { __potato.ai.aiFake(async m => {
    if (m.t === 'init') return { ep: 'wasm', threads: 1 };
    if (m.t === 'load') return { ep: 'wasm' };
    if (m.t === 'probe') { const k = (new TextDecoder().decode(m.bytes).match(/FAKE:(\\w+)/) || [])[1], A = 40 * 52 + 20 * 26 + 10 * 13;
      const o = { det: [[1, 7, A]], seg: [[1, 43, A], [1, 32, 80, 104]] }[k];
      return { inputs: ['images'], outputs: o.map((_, i) => 'output' + i), runs: [o.map((d, i) => ({ name: 'output' + i, dims: d }))] }; }
    throw new Error('흉내 못 냄 ' + m.t); }); })()"""
HK = "__potato.ai.aiHooks.czl"
READY = "window.__potato && __potato.ai && __potato.ai.aiHooks && __potato.ai.aiHooks.czl && __potato.packs && __potato.store && __potato.backup && __potato.files"
LS = "JSON.parse(localStorage.getItem('pote.settings') || '{}')"
IDB = """(op => new Promise((res, rej) => { const r = indexedDB.open('pote'); r.onsuccess = () => { const t = r.result.transaction('blobs', 'readwrite'), o = t.objectStore('blobs'); const q = op(o); t.oncomplete = () => { r.result.close(); res(q && q.result !== undefined ? (q.result instanceof Blob ? { size: q.result.size, name: q.result.name || '' } : q.result) : null); }; t.onerror = () => rej(t.error); }; r.onerror = () => rej(r.error); }))"""
toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.innerText)")
names = lambda page: {k: v['name'] for k, v in (P(page, "__potato.settings.get('czMine')") or {}).items()}
wait_toast = lambda page, t: page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.innerText.includes(t))", arg=t)


def files_js(items):   # [(이름, 바이트)] → 페이지 안의 File 목록
    return '[' + ','.join("new File([Uint8Array.from(atob('%s'), c => c.charCodeAt(0))], '%s')" % (base64.b64encode(b).decode(), n) for n, b in items) + ']'


class App:
    def __init__(self, br, init=None):
        self.ctx = br.new_context(viewport={'width': 1440, 'height': 900}); self.errs = []; self.first = True
        if init: self.ctx.add_init_script(init)

    def open(self, fake=True):
        page = self.ctx.new_page(); page.set_default_timeout(20000); page.on('pageerror', lambda e: self.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
        page.goto(PAGE)
        if self.first: page.click('text="예"'); self.first = False
        page.wait_for_function(READY)
        if fake: P(page, FAKE)
        P(page, HK + ".mineReady()")
        return page

    def offline(self, js):   # 앱을 닫은 채로 같은 저장 공간(file://)을 고쳐요
        q = self.ctx.new_page(); q.goto('file://' + BLANK); r = q.evaluate(js); q.close(); return r

    def close(self):
        ok(not self.errs, '화면 오류 없음', self.errs[:3]); self.ctx.close()


def s1(br):   # 검수 9
    print('1. 탭 두 개에서 내 흰칠 모델 (검수 9)')
    app = App(br); A = app.open(); P(A, PUT % PACKS)
    ok(P(A, HK + ".addMany(%s)" % files_js([('내-찾기.onnx', DET)])) == 1, '탭 A에서 찾기 모델을 넣어요')
    B = app.open()
    ok(P(A, HK + ".addMany(%s)" % files_js([('내-빠르게.onnx', SEG), ('내-정밀하게.onnx', SEGM)])) == 2, '탭 A에서 빠른·정밀 모양 모델을 더 넣어요')
    B.wait_for_function("Object.keys(__potato.settings.get('czMine') || {}).length === 3"); ok(True, '탭 B도 다른 탭이 넣은 기록을 바로 따라가요')
    P(B, HK + ".setMine('det', false)")
    d = app.offline(LS)['czMine']; ok(sorted(d) == ['det', 'segM', 'segN'] and d['det']['on'] is False and d['segN']['on'], '탭 B에서 찾기 모델을 기본으로 돌려도 다른 두 모델 기록이 남아요', d)
    A.close(); B.close()
    C = app.open(); keys = P(C, "__potato.store.idb.keys('blobs')")
    ok(names(C) == {'det': '내-찾기.onnx', 'segN': '내-빠르게.onnx', 'segM': '내-정밀하게.onnx'} and all(('czmine:' + s) in keys for s in ['det', 'segN', 'segM']), '다시 켜도 세 모델과 파일이 그대로예요', names(C), keys)
    ok(P(C, "['det','segN','segM'].map(s => %s.useMine(s))" % HK) == [False, True, True], '켜고 끈 것도 그대로예요')
    C.close()
    # 기록이 옛것(찾기 모델 하나)으로 덮인 경우: 기록에 없는 모델 파일을 지우지 않고 그 파일의 이름으로 되살려요
    app.offline("(() => { const d = %s; d.czMine = { det: d.czMine.det }; d.czMineAt = 9e15; localStorage.setItem('pote.settings', JSON.stringify(d)); return 1; })()" % LS)
    D = app.open()
    ok(names(D) == {'det': '내-찾기.onnx', 'segN': '내-빠르게.onnx', 'segM': '내-정밀하게.onnx'}, '기록에 없는 모델 파일은 지우지 않고 되살려요', names(D))
    wait_toast(D, '내 흰칠 모델 2개(빠른 모양 모델, 정밀 모양 모델)를 되살렸어요'); ok(True, '되살린 것을 괄호 하나로 알려요 (검수 103)')
    # 지운 모델은 되살아나지 않아요 (지운 때를 남겨요)
    P(D, HK + ".dropMine('segN')"); D.close()
    app.offline(IDB + "(o => o.put(new Blob([new Uint8Array(77)]), 'czmine:segN'))")
    E = app.open(); ok(sorted(names(E)) == ['det', 'segM'] and not P(E, "__potato.store.idb.get('blobs', 'czmine:segN').then(b => !!b)"), '지운 모델의 남은 파일은 정리하고 되살리지 않아요', names(E))
    E.close(); app.close()


def s2(br):   # 검수 30
    print('2. 크기가 같은 모양 모델 둘 (검수 30)')
    app = App(br); A = app.open(); P(A, PUT % PACKS)
    n = P(A, HK + ".addMany(%s)" % files_js([('a-det.onnx', DET), ('b-seg-fast.onnx', SEG), ('c-seg-precise.onnx', SEG), ('d-det.onnx', DET)]))
    ok(n == 3 and names(A) == {'det': 'a-det.onnx', 'segN': 'b-seg-fast.onnx', 'segM': 'c-seg-precise.onnx'}, '그림 크기가 같아도 파일 이름(fast·precise)으로 빠른·정밀 자리를 나눠요', n, names(A))
    t = ' '.join(toasts(A))
    ok('내 흰칠 모델 3개를 넣고 켰어요. 찾기 모델은 a-det.onnx, 빠른 모양 모델은 b-seg-fast.onnx, 정밀 모양 모델은 c-seg-precise.onnx예요.' in t and '=' not in t, "넣은 수와 자리를 '은/는'으로 알려요 (검수 103)", t)
    ok('d-det.onnx는 같은 자리에 들어갈 다른 파일을 먼저 골라서 넣지 않았어요' in t, '넣지 않은 파일을 알려요', t)   # onnx(오닉스) 뒤는 '는' (검수 96)
    P(A, "document.querySelectorAll('.toast').forEach(t => t.remove())")
    # 이름·크기로 못 가리면 물어봐요
    P(A, "() => { window.__r = %s.addMany(%s); }" % (HK, files_js([('one.onnx', SEG), ('two.onnx', SEG)])))
    A.wait_for_selector('.dlg >> text=정밀 모양 모델로 쓸 파일을 골라 주세요'); A.click('.dlg-foot >> text=one.onnx')
    ok(P(A, "window.__r") == 2 and names(A)['segM'] == 'one.onnx' and names(A)['segN'] == 'two.onnx', '물어본 대로 정밀 모양 모델을 정해요', names(A))
    t = ' '.join(toasts(A)); ok('전에 넣은 b-seg-fast.onnx, c-seg-precise.onnx는 새 모델로 바꿨어요' in t, '덮인 파일을 알려요', t)   # onnx(오닉스) 뒤는 '는' (검수 96)
    # 파일 크기가 다르면 큰 쪽이 정밀 모양 모델
    P(A, HK + ".addMany(%s)" % files_js([('m1.onnx', onnx('seg', [SEGN], 400)), ('m2.onnx', SEG)]))
    ok(names(A)['segM'] == 'm1.onnx' and names(A)['segN'] == 'm2.onnx', '이름으로 못 가리면 더 큰 파일을 정밀 모양 모델로 넣어요', names(A))
    A.close(); app.close()


def s3(br):   # 검수 53·54
    print('3. 팩 없이 내 모델 넣기, 팩 ZIP 넣기 (검수 53·54)')
    app = App(br); A = app.open()
    P(A, "() => { window.__r = %s.addMany(%s); }" % (HK, files_js([('a.onnx', DET), ('b.onnx', SEG), ('c.onnx', SEGM)])))
    A.wait_for_selector('.dlg[aria-label="AI 팩 넣기"]'); txt = A.inner_text('.dlg')
    ok('모델을 살펴보려면 기본 팩' in txt and '려면 이 기능에는' not in txt, "첫 문장이 '모델을 살펴보려면 기본 팩…이 필요해요'예요 (검수 53)", txt[:200])
    gz = P(A, "__potato.packs.filesOf(['czWasm'])[0].file")
    P(A, """async n => { const z = await __potato.files.makeZip([{ name: '받은 팩/' + n, blob: new Blob([new Uint8Array(100)]) }]), dt = new DataTransfer(); dt.items.add(new File([z], '기본 팩.zip', { type: 'application/zip' }));
      document.querySelector('.dlg .pack-drop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }""", gz)
    A.wait_for_function("n => document.querySelector('.dlg [role=status]').textContent.includes(n) && document.querySelector('.dlg [role=status]').textContent.includes('맞는 팩 파일이 아니거나')", arg=gz)   # 토씨는 이름 끝소리에 맞춰요 (검수 96)
    ok(True, 'ZIP 하나로 묶은 팩 파일도 꺼내서 살펴봐요 (이 시험의 파일은 가짜라 맞지 않다고 해요)')
    A.keyboard.press('Escape'); wait_toast(A, '기본 팩이 없어서 내 흰칠 모델을 넣지 않았어요')
    ok(P(A, "window.__r") == 0, '창을 닫으면 나머지도 멈춰요')
    A.wait_for_timeout(500); ok(A.locator('.dlg[aria-label="AI 팩 넣기"]').count() == 0, "'AI 팩 넣기' 창은 한 번만 떠요")
    ok(not (P(A, "__potato.settings.get('czMine')") or {}), '모델은 넣지 않았어요')
    # 기본 팩(파일 6개) 넣기 창: 모두 받아 한꺼번에 놓으면 된다고 알려요 (검수 54)
    P(A, "__potato.run('app.settings')"); A.wait_for_selector('.dlg'); A.locator('.dlg button, .dlg [role=tab]').filter(has_text='AI 팩').first.click()
    A.locator('.dlg .pack', has_text='기본 팩').locator('button', has_text='넣기').click(); A.wait_for_selector('.dlg[aria-label="AI 팩 넣기"]'); txt = A.inner_text('.dlg[aria-label="AI 팩 넣기"]')
    ok('파일 이름 6개를 하나씩 눌러 모두 받아요' in txt and '받은 파일 6개를 한꺼번에' in txt and 'ZIP 하나로 묶어 넣어도 돼요' in txt, '받은 파일 6개를 한꺼번에(또는 ZIP 하나로) 놓으면 된다고 알려요 (검수 54)', txt)
    ok(A.locator('.dlg[aria-label="AI 팩 넣기"] [data-act="packZip"]').count() == 0, '릴리스에 묶음 ZIP이 없으면(지금) 한 번에 받기 단추를 보이지 않아요')
    A.keyboard.press('Escape'); A.wait_for_timeout(300)
    # 릴리스에 묶음 ZIP을 올리고 packs.json에 적으면: 맨 위에 '한 번에 받기' 하나로 받게 해요
    P(A, "Object.assign(__potato.packs.MAN.packs.base, { zip: 'pote-base-pack.zip', zipSize: 56900000 })")
    A.locator('.dlg .pack', has_text='기본 팩').locator('button', has_text='넣기').click(); A.wait_for_selector('.dlg[aria-label="AI 팩 넣기"] [data-act="packZip"]')
    z = P(A, "(() => { const a = document.querySelector('.dlg[aria-label=\"AI 팩 넣기\"] [data-act=packZip]'); return [a.href, a.textContent, document.querySelector('.dlg[aria-label=\"AI 팩 넣기\"]').innerText]; })()")
    ok(z[0].endswith('/releases/download/packs-7/pote-base-pack.zip') and z[1] == '기본 팩 한 번에 받기 (ZIP 하나, 57MB)' and "'한 번에 받기'를 눌러 ZIP 하나를 받아요" in z[2], "묶음 ZIP이 있으면 '한 번에 받기' 하나로 받게 해요 (검수 54)", z)
    A.close(); app.close()


def s4(br):   # 검수 55
    print('4. 설정 칸이 꽉 찼을 때 (검수 55)')
    app = App(br); A = app.open(); P(A, PUT % PACKS)
    filled = P(A, "(() => { let i = 0; for (const n of [262144, 32768, 4096, 512, 64, 8]) { const s = 'x'.repeat(n); try { for (; i < 2000; i++) localStorage.setItem('남의칸' + i, s); } catch (_) { } } return i; })()")
    ok(filled > 0, f'다른 HTML 파일이 남긴 것처럼 설정 칸을 채웠어요 ({filled}개)')
    SW = "Array.from({ length: 400 }, (_, i) => '#' + ((i * 1234567) % 16777216).toString(16).padStart(6, '0'))"
    P(A, "__potato.settings.set('swatches', %s); __potato.settings.set('theme', 'light')" % SW); ok(P(A, LS).get('theme') != 'light', '설정 칸에는 못 적었어요')
    wait_toast(A, '설정 칸이 꽉 차서 설정을 그곳에 적지 못했어요'); ok(A.locator('.toast .toast-act', has_text='설정 칸 보기').count() == 1, "알림에 '설정 칸 보기' 단추가 있어요")
    ok(P(A, HK + ".addMany(%s)" % files_js([('내-찾기.onnx', DET), ('내-빠르게.onnx', SEG)])) == 2, '꽉 찬 채로 내 모델 둘을 넣어요')
    P(A, "__potato.settings.flush()"); A.close()
    for i in range(2):
        B = app.open(); B.wait_for_timeout(1200)
        t = toasts(B)
        ok(P(B, "__potato.settings.get('theme')") == 'light' and len(P(B, "__potato.settings.get('swatches') || []")) == 400 and sorted(names(B)) == ['det', 'segN'], f'다시 켜도({i + 1}번째) 바꾼 테마·색 견본과 내 모델이 그대로예요', P(B, "__potato.settings.get('theme')"), names(B))
        ok(not [x for x in t if '되살렸어요' in x or '꽉 차서' in x], f'다시 켤 때({i + 1}번째) 알림이 되풀이되지 않아요', t)
        if i == 0: B.close()
    # 설정 칸 보기에서 남의 칸을 비우면 못 적었던 설정을 제자리에 적어요
    P(B, "__potato.settings.set('newW', 1234)")
    P(B, "__potato.run('file.autoBackup')"); B.wait_for_selector('.set-pane [data-act="lsView"]'); ok('설정 칸이 꽉 차서 설정을 다른 저장 공간에' in B.inner_text('.set-pane'), '설정 > 백업에서도 꽉 찬 것을 알려요')
    B.click('.set-pane [data-act="lsView"]'); B.wait_for_selector('.dlg[aria-label="설정 칸 보기"]'); v = B.inner_text('.dlg[aria-label="설정 칸 보기"]')
    ok('이 프로그램 것이 아닌 칸' in v and '꽉 차서 설정을 적지 못하고' in v, '무엇이 칸을 차지하는지 보여요', v[:300])
    B.locator('.dlg[aria-label="설정 칸 보기"] .pack', has_text='이 프로그램 것이 아닌 칸').locator('button').click()
    B.click('.dlg[aria-label$="비우기"] .dlg-foot >> text=비우기'); wait_toast(B, '못 적었던 설정도 제자리에 다시 적었어요')
    d = P(B, LS); ok(d.get('theme') == 'light' and d.get('newW') == 1234 and sorted(d.get('czMine', {})) == ['det', 'segN'], '비운 뒤 설정 칸에 다시 적었어요', {k: d.get(k) for k in ['theme', 'newW']})
    B.close(); app.close()


def s5(br):   # 검수 122
    print('5. 설치판 창 닫기 전에 다 적기 (검수 122)')
    STUB = """window.__log = []; window.__fns = {}; window.__TAURI__ = { core: { invoke: async (c, a) => { __log.push(c); return null; } }, event: { listen: async (n, f) => { __fns[n] = f; return () => {}; } } };"""
    app = App(br, STUB); A = app.open(fake=False)
    A.wait_for_function("__log.includes('close_guard') && !!__fns['pote-before-close']"); ok(True, "켜면 듣기를 붙인 뒤 'close_guard'로 닫기 전에 알려 달라고 해요")
    png = base64.b64encode(samples.char_png()).decode()
    P(A, """async b64 => { let f; if (b64) f = new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], '그림.png', { type: 'image/png' }); else { const c = document.createElement('canvas'); c.width = 64; c.height = 48; f = new File([await new Promise(r => c.toBlob(r))], '그림.png', { type: 'image/png' }); }
      await __potato.image.importFiles([f], { asNew: true }); }""", png)
    P(A, "__potato.settings.set('theme', 'light'); __potato.settings.set('newW', 4321)")
    r = P(A, """async () => { const saved0 = __potato.state.saved; await __fns['pote-before-close'](); await new Promise(r => setTimeout(r, 50));
      const m = await __potato.store.idb.get('blobs', 'settings:mirror'), p = await __potato.store.idb.get('projects', __potato.state.project.id);
      return { saved0, saved: __potato.state.saved, log: __log.slice(), theme: m && m.data.theme, w: m && m.data.newW, at: m && m.at, lsAt: JSON.parse(localStorage.getItem('pote.settings')).__at, media: p ? p.media.length : -1 }; }""")
    ok(r['log'][-1] == 'close_ready' and r['theme'] == 'light' and r['w'] == 4321 and r['at'] == r['lsAt'], "설정을 저장 공간에도 다 적은 뒤에 'close_ready'를 불러요", r)
    ok(r['saved'] and r['media'] >= 1, '고친 작업도 저장을 마친 뒤에 닫혀요', r)
    A.close()
    # 설정 칸에 덜 적힌 채 닫힌 경우(옛 설정으로 돌아감): 다시 켜면 한 벌 더 적어 둔 것으로 되살려요
    app.offline("(() => { const d = %s; d.theme = 'dark'; d.newW = 1; d.__at = d.__at - 5000; localStorage.setItem('pote.settings', JSON.stringify(d)); return 1; })()" % LS)
    B = app.open(fake=False); B.wait_for_function("__potato.settings.get('theme') === 'light'")
    ok(P(B, "__potato.settings.get('newW')") == 4321 and P(B, "document.documentElement.dataset.theme || document.documentElement.className || 'x'") is not None, '다시 켜면 마지막 설정(테마·크기)이 돌아와요')
    B.close(); app.close()


def s6(br):   # 검수 15
    print('6. 모든 작업 백업에 설정도 (검수 15)')
    app = App(br); A = app.open(); P(A, PUT % PACKS)
    P(A, "async () => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; await __potato.image.importFiles([new File([await new Promise(r => c.toBlob(r))], '그림.png', { type: 'image/png' })], { asNew: true }); }")
    ok(P(A, HK + ".addMany(%s)" % files_js([('내-찾기.onnx', DET)])) == 1, '내 흰칠 모델을 넣어요')
    KEY = 'AIzaSyTESTONLY' + 'k' * 25
    P(A, """k => { const S = __potato.settings; S.set('textModel', 'gemini-test-model'); S.set('videoLooks', [{ id: 'l1', name: '내 꾸밈', look: { a: 1 } }]); S.set('apiKey', k); S.set('packDir', 'D:\\\\팩');
      localStorage.setItem('pote.codes', JSON.stringify([{ id: 't1', name: '내 코드 표', at: 1000 }])); localStorage.setItem('pote.codes.t1', JSON.stringify({ id: 't1', name: '내 코드 표', rounds: [] })); }""", KEY)
    r = P(A, """async k => { const B = __potato.backup, z = await B.backupZip(null, null, false, { settings: true }), es = await __potato.files.zipList(new File([z.blob], 'b.zip'));
      const j = JSON.parse(await (await es.find(e => e.name === 'pote-settings/settings.json').blob()).text()), raw = new TextDecoder().decode(new Uint8Array(await z.blob.arrayBuffer()));
      const u8 = new Uint8Array(await z.blob.arrayBuffer()); let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
      return { names: es.map(e => e.name), set: j.settings, local: Object.keys(j.local), mine: Object.keys(j.mine), leak: raw.includes(k), b64: btoa(s), what: z.set }; }""", KEY)
    ok('pote-settings/czmine-det.onnx' in r['names'] and r['mine'] == ['det'], '내 흰칠 모델 파일이 들어가요', r['names'])
    ok(r['set'].get('textModel') == 'gemini-test-model' and r['set'].get('videoLooks') and 'pote.codes.t1' in r['local'], '고른 AI 모델·내 꾸밈·코드 표가 들어가요', r['local'])
    ok('apiKey' not in r['set'] and 'packDir' not in r['set'] and not r['leak'], '제미나이 키와 이 PC에만 맞는 값(팩 폴더)은 넣지 않아요')
    zp = os.path.join(TMP, '백업.zip'); open(zp, 'wb').write(base64.b64decode(r['b64']))
    # 같은 PC에 바로 들여오면 설정이 다 같아서 묻지 않아요
    with A.expect_file_chooser() as fc: P(A, "__potato.run('file.restore')")
    fc.value.set_files(zp); A.click('.dlg-foot >> text=건너뛰기'); A.wait_for_selector('.toast >> text=이미 있는'); A.wait_for_timeout(1200)
    ok(A.locator('.dlg[aria-label="설정도 되살릴까요?"]').count() == 0, '같은 PC에서 설정이 다 같으면 되살릴지 묻지 않아요')
    A.close(); app.close()
    # 새 프로필(새 PC)에서 백업 들여오기 → 물어본 뒤 설정도 되살려요
    app = App(br); B = app.open(fake=False)
    with B.expect_file_chooser() as fc: P(B, "__potato.run('file.restore')")
    fc.value.set_files(zp)
    B.wait_for_selector('.dlg[aria-label="설정도 되살릴까요?"]'); q = B.inner_text('.dlg[aria-label="설정도 되살릴까요?"]')
    ok('이미지 코드 표 1개' in q and '내 흰칠 모델 1개' in q and '제미나이 키와 R2 열쇠는 백업에 없어서' in q, '무엇이 들었는지와 비밀은 없다는 것을 알려요', q)
    B.click('.dlg[aria-label="설정도 되살릴까요?"] .dlg-foot >> text=되살리기'); wait_toast(B, '설정을 되살렸어요')
    S = P(B, "({ t: __potato.settings.get('textModel'), v: __potato.settings.get('videoLooks'), k: __potato.settings.get('apiKey'), d: __potato.settings.get('packDir'), c: localStorage.getItem('pote.codes.t1'), idx: localStorage.getItem('pote.codes') })")
    ok(S['t'] == 'gemini-test-model' and S['v'] and S['v'][0]['name'] == '내 꾸밈' and S['c'] and '내 코드 표' in S['idx'], '새 프로필에 AI 모델·내 꾸밈·코드 표가 돌아와요', S)
    ok(not S['k'] and not S['d'], '키와 팩 폴더는 돌아오지 않아요', S)
    ok(names(B) == {'det': '내-찾기.onnx'} and P(B, "__potato.store.idb.get('blobs', 'czmine:det').then(b => !!b && b.size)") == len(DET), '내 흰칠 모델도 돌아와요', names(B))
    B.close(); app.close()


def s7(br):   # 검수 79·86·87
    print('7. 흰칠 넓히기·흐리게 자리, 설정 이름 (검수 79·86·87)')
    app = App(br); A = app.open(fake=False)
    P(A, "async () => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; await __potato.image.importFiles([new File([await new Promise(r => c.toBlob(r))], '그림.png', { type: 'image/png' })], { asNew: true }); }")
    A.click('.zone-tab[data-panel="ai"]'); A.wait_for_selector('.ai-sec')
    secs = P(A, "[...document.querySelectorAll('.ai-sec')].map(s => [s.querySelector('h3').textContent, [...s.querySelectorAll('.ai-item')].map(b => b.dataset.cmd)])")
    where = {c: t for t, L in secs for c in L}
    ok(where.get('cover.padUp') == '가리기' and where.get('cover.shapeReset') == '가리기', "이미지 작업실에서 흰칠 넓히기·흐리게가 '가리기' 묶음에 있어요", secs)
    P(A, "__potato.settings.set('room', 'video')"); A.wait_for_timeout(400)
    if A.locator('.zone-tab[data-panel="ai"]').count(): A.click('.zone-tab[data-panel="ai"]'); A.wait_for_timeout(200)
    vids = P(A, "[...document.querySelectorAll('.ai-item')].map(b => b.dataset.cmd)")
    ok(not [c for c in vids if c.startswith('cover.')], '영상 작업실 AI 칸에는 흰칠 넓히기·흐리게가 안 보여요', vids)
    P(A, "__potato.settings.set('room', 'image')"); A.wait_for_timeout(300)
    P(A, "__potato.run('app.settings')"); A.wait_for_selector('.dlg'); A.locator('.dlg button, .dlg [role=tab]').filter(has_text='AI 팩').first.click(); A.wait_for_timeout(300)
    t = A.inner_text('.dlg')
    ok('내 흰칠 모델' in t and '내 검열 모델' not in t and '(.onnx)' not in t, "'내 흰칠 모델'로 부르고 '(.onnx)'를 빼요 (검수 86)", [l for l in t.split('\n') if '모델' in l][:12])
    ok('빠른 모양 모델' in t and '정밀 모양 모델' in t and '모양 모델 (' not in t, '빠른·정밀 모양 모델 이름을 하나로 맞춰요', [l for l in t.split('\n') if '모양' in l])
    ok('고르기 윤곽 모델' in t and '큰 윤곽 팩' in t and '흰칠 정밀 팩' in t and '정밀하게' not in t, "윤곽 쪽은 '고르기 윤곽 모델·큰 윤곽 팩', 흰칠 쪽은 '흰칠 정밀 팩'으로 나눠요 (검수 87)", [l for l in t.split('\n') if '정밀' in l or '윤곽' in l])
    A.close(); app.close()


def s8(br):   # 2차 검증에서 남은 것
    print('8. 사용법 새 소식, 백업 알림, 설정 칸 보기, 한 벌 더의 키 (검수 86·15·55)')
    app = App(br); A = app.open(fake=False)
    # 사용법 맨 앞 '이번 판에 새로 생긴 것': 줄 이름이 새 이름이고, 자세히가 모두 아래 설명 줄로 가요 (검수 86)
    A.keyboard.press('F1'); A.wait_for_selector('.help'); A.wait_for_timeout(200)
    NEW = '.help-sec[data-sec="이번 판에 새로 생긴 것"]'
    rows = P(A, "s => [...document.querySelectorAll(s + ' tr')].map(t => [t.dataset.row, [...t.querySelectorAll('.help-go button')].some(b => b.textContent === '자세히')])", NEW)
    ok('내 흰칠 모델' in [r[0] for r in rows] and '내 검열 모델' not in [r[0] for r in rows], "새 소식 줄도 '내 흰칠 모델'로 불러요", rows)
    bad = []
    for name, more in rows:
        if not more: continue
        A.locator(NEW + ' tr[data-row="%s"]' % name).locator('button', has_text='자세히').click(); A.wait_for_timeout(120)
        hit = P(A, "[...document.querySelectorAll('.help tr.help-hit')].map(t => t.closest('.help-sec').dataset.sec + '|' + t.dataset.row)")
        if not hit or hit[0].startswith('이번 판에'): bad.append(name)
        P(A, "document.querySelectorAll('.help tr.help-hit').forEach(t => t.classList.remove('help-hit'))")
    ok(not bad and len([r for r in rows if r[1]]) >= 10, "새 소식의 '자세히'가 모두 아래 설명 줄로 가요", bad)
    A.locator(NEW + ' tr[data-row="내 흰칠 모델"]').locator('button', has_text='자세히').click(); A.wait_for_timeout(150)
    hit = P(A, "[...document.querySelectorAll('.help tr.help-hit')].map(t => t.closest('.help-sec').dataset.sec + '|' + t.dataset.row)")
    ok(hit == ['AI 도구|내 흰칠 모델'], "'내 흰칠 모델'의 자세히는 AI 도구의 내 흰칠 모델 설명으로 가요", hit)
    A.keyboard.press('Escape'); A.wait_for_timeout(200)
    # 백업 끝 알림: 조사는 끝 말에 맞추고, 실제로 넣은 것만 말해요 (모델·코드 표가 없으면 '설정'만)
    P(A, "async () => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; await __potato.image.importFiles([new File([await new Promise(r => c.toBlob(r))], '그림.png', { type: 'image/png' })], { asNew: true }); }")
    A.wait_for_function("__potato.state.saved"); clear = "document.querySelectorAll('.toast').forEach(t => t.remove())"
    with A.expect_download(): P(A, "__potato.run('file.backup')")
    wait_toast(A, '로 저장했어요'); t = ' '.join(toasts(A))
    ok('작업 1개를 백업 파일' in t and '개을' not in t, "이 작업 백업 알림이 '작업 1개를'이에요", t)
    P(A, clear)
    with A.expect_download(): P(A, "__potato.run('file.backupAll')")
    wait_toast(A, '로 저장했어요'); t = ' '.join(toasts(A))
    ok('작업 1개와 설정을 백업 파일' in t and '코드 표' not in t and '흰칠 모델' not in t, '모델·코드 표가 없으면 모든 작업 백업 알림에 설정만 말해요', t)
    P(A, clear)
    P(A, "() => { localStorage.setItem('pote.codes', JSON.stringify([{ id: 't1', name: '표', at: 1000 }])); localStorage.setItem('pote.codes.t1', JSON.stringify({ id: 't1', rounds: [] })); }")
    with A.expect_download(): P(A, "__potato.run('file.backupAll')")
    wait_toast(A, '로 저장했어요'); t = ' '.join(toasts(A))
    ok('작업 1개와 설정·이미지 코드 표를 백업 파일' in t and '흰칠 모델' not in t, '코드 표가 있으면 그것도 말하고 조사를 맞춰요', t)
    P(A, clear)
    # 같은 PC에 설정만 든 ZIP(자동 백업의 [settings].zip 모양)을 들여오면, 바뀔 것이 없다고 알려요
    b64 = P(A, """async () => { const z = await __potato.backup.backupZip([], null, false, { settings: 'settings' }), u8 = new Uint8Array(await z.blob.arrayBuffer()); let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(s); }""")
    zp = os.path.join(TMP, '포테 설정 [settings].zip'); open(zp, 'wb').write(base64.b64decode(b64))
    with A.expect_file_chooser() as fc: P(A, "__potato.run('file.restore')")
    fc.value.set_files(zp); wait_toast(A, '바꿀 것이 없어요'); t = ' '.join(toasts(A))
    ok('이 백업에 든 설정, 이미지 코드 표 1개는 이 컴퓨터와 같아서 바꿀 것이 없어요.' in t and A.locator('.dlg').count() == 0, '같은 PC에서 설정만 든 ZIP을 들여오면 바꿀 것이 없다고 알려요', t)
    P(A, clear)
    # 설정 칸 보기: 한도(5MB)와 같은 단위로 세요
    P(A, "(() => { let i = 0; for (const n of [262144, 32768, 4096, 512, 64, 8]) { const s = 'x'.repeat(n); try { for (; i < 2000; i++) localStorage.setItem('남의칸' + i, s); } catch (_) { } } return i; })()")
    P(A, "__potato.run('file.autoBackup')"); A.wait_for_selector('.set-pane [data-act="lsView"]'); A.click('.set-pane [data-act="lsView"]')
    A.wait_for_selector('.dlg[aria-label="설정 칸 보기"]'); v = A.inner_text('.dlg[aria-label="설정 칸 보기"]')
    m = re.search(r'설정 칸 5MB 가운데 ([\d.]+)MB\((\d+)%\)를 쓰고 있어요', v)
    ok(m and 4.5 <= float(m.group(1)) <= 5.5 and 90 <= int(m.group(2)) <= 100, '꽉 찬 설정 칸을 5MB 가운데 몇 MB(몇 %)로 앞뒤 맞게 보여요', v[:200])
    A.locator('.dlg[aria-label="설정 칸 보기"] .pack', has_text='이 프로그램 것이 아닌 칸').locator('button').click()
    c = A.inner_text('.dlg[aria-label$="비우기"]'); ok(re.search(r'칸 \d+개\([\d.]+MB\)를 비울까요', c), '비우기 창의 크기와 조사도 맞아요', c[:200])
    A.click('.dlg[aria-label$="비우기"] .dlg-foot >> text=비우기'); wait_toast(A, '비웠어요'); A.keyboard.press('Escape'); A.keyboard.press('Escape')
    # 설정 한 벌 더에는 제미나이 키를 적지 않아요. 키를 지우고 곧바로 창이 끝나도 지운 키가 남지 않아요
    KEY = 'AIzaMIRROR' + 'q' * 29
    P(A, "k => __potato.settings.set('apiKey', k)", KEY); P(A, "__potato.settings.flush()")
    m = P(A, "__potato.store.idb.get('blobs', 'settings:mirror')")
    ok(m and 'apiKey' not in m['data'] and KEY not in str(m) and m['data'].get('theme'), '설정 한 벌 더에는 제미나이 키가 없어요', list((m or {}).get('data', {}))[:8])
    ok(P(A, LS).get('apiKey') == KEY, 'HTML판 키는 예전처럼 설정 칸에 남아요')
    A.close()
    # 예전 판이 키까지 적어 둔 더 새 한 벌이 있어도, 거기서 키를 되살리지 않아요
    app.offline(IDB + "(o => o.put({ at: 9e15, data: { theme: 'light', apiKey: 'AIzaOLDMIRROR' } }, 'settings:mirror'))")
    app.offline("(() => { const d = %s; d.apiKey = ''; d.__at = 1000; localStorage.setItem('pote.settings', JSON.stringify(d)); return 1; })()" % LS)
    B = app.open(fake=False); B.wait_for_function("__potato.settings.get('theme') === 'light'")
    ok(P(B, "__potato.settings.get('apiKey')") == '', '예전 한 벌에 남은 키는 되살리지 않아요', P(B, "__potato.settings.get('apiKey')"))
    B.close(); app.close()


with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    for i, f in enumerate([s1, s2, s3, s4, s5, s6, s7, s8], 1):
        if len(sys.argv) > 1 and str(i) not in sys.argv[1:]: continue
        try: f(br)
        except Exception as e: ok(False, f'{f.__name__} 멈춤', repr(e)[:600])
    br.close()
if FAIL: print('틀린 것:', FAIL); sys.exit(1)
print('b18_g8 ok')
