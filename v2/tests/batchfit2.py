"""용량 맞추기 더 보기 (베타 15 검수 13번): 긴 쪽이 16383px보다 긴 그림(긴 웹툰)  (python3 -I tests/batchfit2.py)
WebP는 한 변이 16383px까지라 크롬은 더 긴 그림을 알리지 않고 잘라 버려요. 'PNG면 WebP로 바꿔서'를 골랐어도
잘린 WebP를 맞췄다고 내지 않고 까닭을 알려요. JPG로 바꾸기·크기 줄이기는 그대로 돼요.
1) 계산: WebP로는 맞췄다고 하지 않고(why = tall), JPG로는 길이 그대로
2) 그림판 내보내기 창: 알림에 까닭, 파일은 만들지 않아요
3) 일괄 처리: 그 그림은 오류 기록과 끝 알림에 이름·까닭을 남기고 내지 않아요. 용량 맞추기를 끄고 WebP로 저장하면 R2 배포처럼 원래 형식(PNG)으로 저장하고 알려요 (베타 17 검수 46번)"""
import os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []
W, H = 64, 17000


def ok(c, what, *more):
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:600] for m in more]), flush=True)
    if not c: FAIL.append(what)


def start(pw, dl=False):
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=dl); page = ctx.new_page(); page.set_default_timeout(60000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.batch && __potato.fit && __potato.picked")
    P(page, "window.showDirectoryPicker = undefined")
    return br, page


def done(br, page):
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


# 잡음 그림 (PNG가 잘 줄지 않게)
NOISE = """([w, hh]) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d'), id = g.createImageData(w, hh); let s = 99;
  for (let i = 0; i < id.data.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; id.data[i] = s & 255; id.data[i + 1] = (s >> 8) & 255; id.data[i + 2] = (s >> 16) & 255; id.data[i + 3] = 255; } g.putImageData(id, 0, 0); return c; }"""
ADD = """async ([n, w, hh]) => { const c = (%s)([w, hh]); const f = new File([await new Promise(r => c.toBlob(r, 'image/png'))], n, { type: 'image/png' });
  const before = __potato.state.project.media.length; await __potato.image.importFiles([f], { asNew: false }); return __potato.state.project.media.slice(before).map(m => m.id)[0]; }""" % NOISE
toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent)")
clear_toasts = lambda page: P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")


def wait_toast(page, text, ms=60000):
    page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)


def s1(pw):
    br, page = start(pw)
    r = P(page, """async ([w, hh]) => { const F = __potato.fit, C = (%s)([w, hh]);
      const enc = async (t, q, k) => { const d = document.createElement('canvas'); d.width = Math.max(1, Math.round(w * k)); d.height = Math.max(1, Math.round(hh * k)); const g = d.getContext('2d'); g.drawImage(C, 0, 0, d.width, d.height); return new Promise(res => d.toBlob(res, t, q / 100)); };
      const png = (await enc('image/png', 92, 1)).size, max = Math.floor(png * 0.4);
      const a = await F.fitEncode(enc, 'image/png', 92, { max, png: 'webp', w, h: hh }), b = await F.fitEncode(enc, 'image/png', 92, { max, png: 'jpg', w, h: hh });
      const dims = async x => { const i = await createImageBitmap(x); const v = [i.width, i.height]; i.close(); return v; };
      let c = ''; try { await F.fitEncode(enc, 'image/webp', 90, { max: 0, w, h: hh }); c = 'made'; } catch (e) { c = (e.why || '') + ':' + e.message; }
      return { c, png, max, a: [a.fit, a.why || '', a.tries, F.fitFail(a, 2, '긴그림')], b: [b.fit, b.type, b.blob.size <= max, await dims(b.blob)], plain: F.fitFail({ fit: false }, 2) }; }""" % NOISE, [W, H])
    ok(r['a'][0] is False and r['a'][1] == 'tall' and r['a'][2] == 1, 'PNG → WebP: 너무 길면 만들어 보지도 않고 맞췄다고 하지 않아요', r['a'])
    ok("'긴그림' 그림은 너무 길어서" in r['a'][3] and '16383px' in r['a'][3] and "'PNG가 넘을 때'" in r['a'][3], '까닭 글: 너무 길어서 WebP로 못 바꾸니 다른 것을 고르라고', r['a'][3])
    ok(r['b'][0] and r['b'][1] == 'image/jpeg' and r['b'][2] and r['b'][3] == [W, H], 'PNG → JPG는 길이 그대로 맞춰요 (잘리지 않아요)', r['b'])
    ok(r['c'].startswith('tall:') and '너무 길어서' in r['c'], 'WebP로 저장할 때도(용량 맞추기 없이) 잘린 그림을 만들지 않고 알려요', r['c'])
    ok(r['plain'] == '2MB 안으로 맞추지 못했어요. 용량을 조금 늘려 주세요.', '다른 까닭이면 예전 글 그대로', r['plain'])
    done(br, page)


def s2(pw):
    br, page = start(pw, dl=True)
    P(page, ADD, ['긴그림.png', W, H]); page.wait_for_function("__potato.state.project.canvases.length === 1")
    P(page, "__potato.settings.set('imgExport', { scope: 'cur', fmt: 'png', q: 90, k: 1, cap: { on: true, mb: 0.5, png: 'webp' } })")
    dls = []; page.on('download', lambda d: dls.append(d.suggested_filename))
    P(page, "__potato.run('file.exportDlg')"); page.wait_for_selector('.dlg >> text=그림판 내보내기')
    clear_toasts(page); page.click('.dlg-foot >> text=내보내기'); wait_toast(page, '너무 길어서'); page.wait_for_timeout(500)
    ok(not dls, '잘린 WebP 파일은 만들지 않아요', dls)
    ok(any('16383px' in t for t in toasts(page)), '알림에 까닭', toasts(page))
    P(page, "__potato.settings.set('imgExport', { scope: 'cur', fmt: 'png', q: 90, k: 1, cap: { on: true, mb: 0.5, png: 'jpg' } })")
    clear_toasts(page)
    with page.expect_download() as dl: P(page, "__potato.run('file.export')")
    look = P(page, "(async d => { const b = new Blob([new Uint8Array(d)]), bmp = await createImageBitmap(b); return [bmp.width, bmp.height, b.size]; })(%s)" % list(open(dl.value.path(), 'rb').read()))
    ok(dl.value.suggested_filename == '긴그림.jpg' and look[:2] == [W, H] and look[2] <= 500000, 'JPG로 바꾸기를 고르면 길이 그대로 0.5MB 안으로', dl.value.suggested_filename, look)
    done(br, page)


def s3(pw):
    br, page = start(pw)
    tid = P(page, ADD, ['긴그림.png', W, H]); sid = P(page, ADD, ['작은그림.png', 300, 300])
    P(page, "__potato.settings.set('room', 'batch')"); page.wait_for_selector('.batch-row')
    P(page, "ids => { __potato.picked.clear(); ids.forEach(i => __potato.picked.add(i)); }", [tid, sid])
    P(page, "p => __potato.settings.set('batch', { ...(__potato.settings.get('batch') || {}), ...p })", {'from': 'picked', 'out': 'bin', 'fmt': 'same', 'cap': {'on': True, 'mb': 0.1, 'png': 'webp'}})
    m0 = P(page, "__potato.state.project.media.length"); clear_toasts(page)
    P(page, "__potato.run('batch.run')"); wait_toast(page, '하지 못했어요')
    page.wait_for_function("n => __potato.state.project.media.length >= n", arg=m0 + 1); page.wait_for_timeout(300)
    out = P(page, "n => __potato.state.project.media.slice(n).map(m => m.name)", m0)
    ok(out == ['작은그림.webp'], '긴 그림은 내지 않고, 작은 그림은 WebP로 맞춰요', out)
    t = P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' ')")
    ok("'긴그림.png'(" in t and '너무 길어서' in t, '끝 알림에 못 한 그림 이름과 까닭이 나와요', t)
    log = P(page, "(() => { const k = Object.keys(localStorage).find(k => k.endsWith('.errlog')); return k ? JSON.parse(localStorage.getItem(k)).map(r => r.msg) : []; })()")
    ok(any('긴그림.png' in x and '너무 길어서' in x for x in log), '오류 기록에 그림 이름과 까닭', log[:3])
    P(page, "p => __potato.settings.set('batch', { ...(__potato.settings.get('batch') || {}), ...p })", {'fmt': 'image/webp', 'cap': {'on': False, 'mb': 5, 'png': 'shrink'}})
    m0 = P(page, "__potato.state.project.media.length"); clear_toasts(page); page.wait_for_timeout(1600)
    P(page, "__potato.run('batch.run')"); wait_toast(page, '원래 형식으로 저장했어요')
    page.wait_for_function("n => __potato.state.project.media.length >= n", arg=m0 + 2); page.wait_for_timeout(300)
    out = P(page, "n => __potato.state.project.media.slice(n).map(m => [m.name, m.w, m.h])", m0)
    ok(sorted(x[0] for x in out) == sorted(['긴그림.png', '작은그림.webp']) and [x for x in out if x[0] == '긴그림.png'][0][1:] == [W, H], 'WebP로 저장할 때 긴 그림은 잘린 WebP 대신 원래 형식(PNG) 그대로 길이를 지켜요', out)
    done(br, page)


import sys
ONLY = sys.argv[1:]
with sync_playwright() as pw:
    for f in (s1, s2, s3):
        if ONLY and f.__name__ not in ONLY: continue
        print(f.__name__, flush=True)
        try: f(pw)
        except Exception as e:
            import traceback; traceback.print_exc(); FAIL.append(f.__name__ + ': ' + str(e)[:300])
if FAIL:
    print('틀림', len(FAIL), FAIL); raise SystemExit(1)
print('batchfit2: 모두 통과')
