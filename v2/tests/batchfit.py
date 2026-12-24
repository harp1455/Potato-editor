"""그림 용량 맞추기(정지 그림)와 일괄 처리의 보정·워터마크 칸 (베타 15 검수 13·16번)  (python3 -I tests/batchfit.py)
1) 용량 맞추기 계산: 넘지 않아요, 화질은 가장 높게, 가장 낮은 화질로도 넘으면 크기를 줄여요, PNG는 크기 줄이기·형식 바꾸기, 못 맞추면 맞췄다고 하지 않아요
2) 그림판 내보내기 창: 옛 설정은 그대로(꺼짐), 켜면 용량 안으로, PNG면 WebP로 바꾸기·크기 줄이기, Ctrl+E도 같은 설정, 알림에 용량
3) 그림 저장 설정 창: 용량 맞추기와 PNG→JPG
4) 일괄 처리: 보정(밝기·프리셋·필터 파일), 흰칠은 하얀 그대로, 워터마크(글자·그림·바둑판·9곳), 차례(보정 → 흰칠 → 워터마크), 긴 그림 조각 계산,
   용량 맞추기(넘는 것만 다시 굽기, PNG→WebP), 미리 보기, 빈 워터마크 막기, 내 방법에 담기, 옛 설정·옛 방법"""
import os
import tempfile
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []
TMP = tempfile.mkdtemp()


def ok(c, what, *more):   # 하나가 틀려도 끝까지 보고 마지막에 한꺼번에 알려요
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:600] for m in more]), flush=True)
    if not c: FAIL.append(what)


def start(pw, dl=False):
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=dl); page = ctx.new_page(); page.set_default_timeout(30000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.batch && __potato.fit && __potato.picked")
    P(page, "window.showDirectoryPicker = undefined")   # 저장은 내려받기로
    return br, page


def done(br, page):
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


# 그림 만들기: [이름, 폭, 높이, 종류(gray 한 색 / grad 세로로 밝아짐 / noise 잡음 / logo 투명 바탕의 빨간 네모), 색]. 보관함에 넣고 이름 → id
MAKE = """async specs => { const files = [];
  for (const [n, w, hh, kind, col] of specs) { const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d');
    if (kind === 'gray') { g.fillStyle = col; g.fillRect(0, 0, w, hh); }
    else if (kind === 'grad') { for (let y = 0; y < hh; y++) { const v = Math.round(20 + 200 * y / (hh - 1)); g.fillStyle = `rgb(${v},${Math.round(v * 0.7)},${Math.round(v * 0.4)})`; g.fillRect(0, y, w, 1); } }
    else if (kind === 'noise') { const id = g.createImageData(w, hh); let s = 12345; for (let i = 0; i < id.data.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; const t = (i / 4) % w; id.data[i] = (t * 3 + (s & 63)) & 255; id.data[i + 1] = ((s >> 6) & 255); id.data[i + 2] = (((i / 4 / w) | 0) * 2 + (s >> 14 & 31)) & 255; id.data[i + 3] = 255; } g.putImageData(id, 0, 0); }
    else if (kind === 'logo') { g.fillStyle = '#ff0000'; g.fillRect(0, 0, w, hh); }
    files.push(new File([await new Promise(r => c.toBlob(r, 'image/png'))], n, { type: 'image/png' })); }
  const before = __potato.state.project.media.length; await __potato.image.importFiles(files, { asNew: false });
  return Object.fromEntries(__potato.state.project.media.slice(before).map(m => [m.name, m.id])); }"""
# 보관함 그림의 화소: [id, [[x, y], ...]] → { w, h, size, type, name, px }
PIX = """async ([id, pts]) => { const m = __potato.state.project.media.find(x => x.id === id), b = await __potato.store.mediaBlob(id), bmp = await createImageBitmap(b), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  return { w: bmp.width, h: bmp.height, size: b.size, type: b.type, name: m && m.name, px: pts.map(([x, y]) => [...g.getImageData(Math.round(x), Math.round(y), 1, 1).data]) }; }"""
# 한 곳 안에서 조건에 맞는 화소 수: [id, [x, y, w, h], 조건 글('r > 190 && g > 190')]
COUNT = """async ([id, [x, y, w, hh], cond]) => { const b = await __potato.store.mediaBlob(id), bmp = await createImageBitmap(b), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  const d = g.getImageData(x, y, w, hh).data, f = new Function('r', 'g', 'b', 'a', 'return ' + cond); let n = 0; for (let i = 0; i < d.length; i += 4) if (f(d[i], d[i + 1], d[i + 2], d[i + 3])) n++; return n; }"""
# 내려받은 파일: 크기와 그림 크기
LOOK = "(async d => { const b = new Blob([new Uint8Array(d)]), bmp = await createImageBitmap(b); return [bmp.width, bmp.height, b.size]; })"
SETB = "p => __potato.settings.set('batch', { ...(__potato.settings.get('batch') || {}), ...p })"
toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent)")
clear_toasts = lambda page: P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")


def wait_toast(page, text, ms=30000):
    page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)


def run_bin(page, ids, n=None):   # 고른 그림만 일괄 처리해서 보관함의 새 폴더로. 결과 id들 (차례 그대로)
    P(page, "ids => { __potato.picked.clear(); ids.forEach(i => __potato.picked.add(i)); }", ids)
    P(page, SETB, {'from': 'picked', 'out': 'bin'}); m0 = P(page, "__potato.state.project.media.length")
    P(page, "__potato.run('batch.run')")
    page.wait_for_function("n => __potato.state.project.media.length >= n", arg=m0 + (n or len(ids)), timeout=60000)
    page.wait_for_timeout(150)
    return P(page, "n => __potato.state.project.media.slice(n).map(m => m.id)", m0)


# ===== 1) 용량 맞추기 계산 =====
FITJS = """async () => { const F = __potato.fit, out = {};
  const mk = (w, hh) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d'); const id = g.createImageData(w, hh); let s = 7;
    for (let i = 0; i < id.data.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; const x = (i / 4) % w, y = (i / 4 / w) | 0; id.data[i] = (x + (s & 31)) & 255; id.data[i + 1] = (y + (s >> 5 & 31)) & 255; id.data[i + 2] = ((x + y) / 2 + (s >> 10 & 15)) & 255; id.data[i + 3] = 255; } g.putImageData(id, 0, 0); return c; };
  const C = mk(700, 500);
  const encOf = c => { const e = async (t, q, k) => { e.n++; const w = Math.max(1, Math.round(c.width * k)), hh = Math.max(1, Math.round(c.height * k)), d = document.createElement('canvas'); d.width = w; d.height = hh; const g = d.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, w, hh); return new Promise(r => d.toBlob(r, t, q / 100)); }; e.n = 0; return e; };
  const size = async (t, q) => (await encOf(C)(t, q, 1)).size, pick = r => ({ fit: r.fit, size: r.blob.size, max: r.max, q: r.q, k: r.k, tries: r.tries, type: r.type, how: F.fitHow(r) });
  // a) JPG: 처음 화질 용량의 절반 → 화질만 낮춰 맞추고, 더 높은 화질(3 위로)은 모두 넘어요
  const j92 = await size('image/jpeg', 92); let e = encOf(C), r = await F.fitEncode(e, 'image/jpeg', 92, { max: Math.floor(j92 * 0.5), w: 700, h: 500 });
  out.a = pick(r); out.a.calls = e.n; const hi = []; for (let q = r.q + 3; q <= 92; q++) hi.push(await size('image/jpeg', q)); out.a.minHigher = hi.length ? Math.min(...hi) : 1e15;
  // b) 이미 작으면 한 번만 만들어요 (화질 그대로)
  e = encOf(C); r = await F.fitEncode(e, 'image/webp', 85, { max: 50e6, w: 700, h: 500 }); out.b = pick(r); out.b.calls = e.n;
  // c) 끄면(max 0) 한 번만
  e = encOf(C); r = await F.fitEncode(e, 'image/png', 85, { max: 0 }); out.c = pick(r); out.c.calls = e.n;
  // d) 아주 작게: 화질 50으로도 넘으면 크기를 줄여요
  e = encOf(C); r = await F.fitEncode(e, 'image/webp', 92, { max: 15000, w: 700, h: 500 }); out.d = pick(r); out.d.calls = e.n;
  // e) PNG: 크기 줄이기 / WebP로 / JPG로
  const p0 = (await encOf(C)('image/png', 92, 1)).size;
  r = await F.fitEncode(encOf(C), 'image/png', 92, { max: Math.floor(p0 * 0.6), png: 'shrink', w: 700, h: 500 }); out.e1 = pick(r);
  r = await F.fitEncode(encOf(C), 'image/png', 92, { max: Math.floor(p0 * 0.3), png: 'webp', w: 700, h: 500 }); out.e2 = pick(r);
  r = await F.fitEncode(encOf(C), 'image/png', 92, { max: Math.floor(p0 * 0.3), png: 'jpg', w: 700, h: 500 }); out.e3 = pick(r);
  // f) 맞출 수 없는 용량이면 맞췄다고 하지 않아요
  r = await F.fitEncode(encOf(C), 'image/webp', 92, { max: 12, w: 700, h: 500 }); out.f = pick(r);
  // g) 여러 용량에서(2KB 밑은 JPG 머리만으로도 넘어서 빼요): 모두 맞추고, 그 용량 이하
  const S = mk(260, 200), bad = []; let n = 0;
  for (const t of ['image/jpeg', 'image/webp', 'image/png']) for (const frac of [0.97, 0.8, 0.55, 0.33, 0.18, 0.07, 0.02]) {
    const base = (await encOf(S)(t, 90, 1)).size, max = Math.max(2000, Math.floor(base * frac)); const x = await F.fitEncode(encOf(S), t, 90, { max, png: 'shrink', w: 260, h: 200 }); n++;
    if (!x.fit || x.blob.size > max || x.tries > 17) bad.push([t, frac, max, x.blob.size, x.fit, x.tries]); }
  out.g = { n, bad };
  // h) 설정 모양 다듬기: 옛 설정(없음)·틀린 값
  out.h = [F.fitOf(undefined), F.fitOf({ on: 1, mb: 'x', png: 'zzz' }), F.fitOf({ mb: 0.001 }).mb, F.fitOf({ mb: 9999 }).mb, F.fitMax({ on: true, mb: 2 }), F.fitMax({ on: false, mb: 2 })];
  // i) 알림 글
  const one = await F.fitEncode(encOf(C), 'image/jpeg', 92, { max: Math.floor(j92 * 0.5), w: 700, h: 500 });
  out.i = [F.fitTail([{ blob: one.blob, fit: one }], { on: true, mb: 1.5 }), F.fitTail([{ blob: one.blob, fit: one }, { blob: new Blob([new Uint8Array(1000)]) }], { on: true, mb: 1.5 }), F.fitTail([{ blob: one.blob, fit: one }], { on: false, mb: 2 }), F.mbText(1234567), F.mbText(25000)];
  return out; }"""


def s1(pw):
    br, page = start(pw)
    o = P(page, FITJS)
    a = o['a']; ok(a['fit'] and a['size'] <= a['max'] and a['k'] == 1 and 50 <= a['q'] < 92 and a['type'] == 'image/jpeg', 'JPG: 화질만 낮춰 용량 안으로', a)
    ok(a['minHigher'] > a['max'], 'JPG: 찾은 화질보다 3 넘게 높으면 모두 넘어요 (거의 가장 높은 화질)', a)
    ok(a['calls'] <= 9 and a['tries'] == a['calls'], 'JPG: 많아야 9번 만들어 봐요', a)
    ok(o['b']['calls'] == 1 and o['b']['q'] == 85 and o['b']['how'] == '', '이미 작으면 한 번만, 화질 그대로', o['b'])
    ok(o['c']['calls'] == 1 and o['c']['fit'], '끄면 한 번만 만들어요', o['c'])
    d = o['d']; ok(d['fit'] and d['size'] <= 15000 and d['q'] == 50 and d['k'] < 1 and '크기' in d['how'], '화질 50으로도 넘으면 크기를 조금씩 줄여요', d)
    e1, e2, e3 = o['e1'], o['e2'], o['e3']
    ok(e1['fit'] and e1['type'] == 'image/png' and e1['k'] < 1 and e1['size'] <= e1['max'], 'PNG + 크기 줄이기: PNG 그대로 크기만', e1)
    ok(e2['fit'] and e2['type'] == 'image/webp' and e2['size'] <= e2['max'] and 'WebP로 바꿈' in e2['how'], 'PNG + WebP로 바꾸기', e2)
    ok(e3['fit'] and e3['type'] == 'image/jpeg' and e3['size'] <= e3['max'] and 'JPG로 바꿈' in e3['how'], 'PNG + JPG로 바꾸기', e3)
    ok(not o['f']['fit'], '맞출 수 없는 용량이면 맞췄다고 하지 않아요', o['f'])
    ok(o['g']['n'] == 21 and not o['g']['bad'], '여러 형식·용량 21가지 모두 넘지 않아요', o['g'])
    h = o['h']
    ok(h[0] == {'on': False, 'mb': 5, 'png': 'shrink'} and h[1] == {'on': True, 'mb': 5, 'png': 'shrink'} and h[2] == 0.05 and h[3] == 500 and h[4] == 2000000 and h[5] == 0, '설정 모양 다듬기 (옛 설정은 꺼짐, 틀린 값은 처음 값)', h)
    i = o['i']
    ok(i[0].startswith(' 용량은 ') and '1.5MB 이하' in i[0] and '화질 92 → ' in i[0], '한 장 알림: 용량과 낮춘 화질', i[0])
    ok(i[1].startswith(' 모두 1.5MB 이하예요 (가장 큰 것 ') and '화질을 낮춘 것 1장' in i[1], '여러 장 알림: 가장 큰 것과 바꾼 수', i[1])
    ok(i[2] == '' and i[3] == '1.23MB' and i[4] == '25KB', '끄면 알림 없음, 용량 글', i[2:])
    done(br, page)


# ===== 2) 그림판 내보내기 창 =====
def s2(pw):
    br, page = start(pw, dl=True)
    P(page, MAKE, [['잡음.png', 800, 600, 'noise', '']]); page.wait_for_function("__potato.state.project.canvases.length === 1")
    P(page, "__potato.settings.set('imgExport', { scope: 'cur', fmt: 'png', q: 90, k: 1 })")   # 용량 맞추기가 없던 옛 설정
    look = lambda path: P(page, LOOK + "(%s)" % list(open(path, 'rb').read()))

    def export(**o):
        P(page, "__potato.run('file.exportDlg')"); page.wait_for_selector('.dlg >> text=그림판 내보내기')
        for k, v in o.items():
            el = page.locator('.dlg [aria-label="%s"]' % k)
            if isinstance(v, bool): el.set_checked(v)
            elif el.evaluate('e => e.tagName') == 'SELECT': el.select_option(str(v))
            else: el.fill(str(v)); el.dispatch_event('change')
        clear_toasts(page)
        with page.expect_download() as dl: page.click('.dlg-foot >> text=내보내기')
        return dl.value.suggested_filename, dl.value.path()

    P(page, "__potato.run('file.exportDlg')"); page.wait_for_selector('.dlg >> text=그림판 내보내기')
    st = P(page, "(() => { const q = s => document.querySelector('.dlg [aria-label=\"' + s + '\"]'); return [q('용량 맞추기').checked, q('용량 (MB 이하)').disabled, q('PNG가 넘을 때').closest('label').hidden]; })()")
    ok(st == [False, True, True], '옛 설정이면 용량 맞추기는 꺼진 채, PNG 칸도 숨어요', st)
    page.locator('.dlg [aria-label="용량 맞추기"]').check(); ok(P(page, "!document.querySelector('.dlg [aria-label=\"PNG가 넘을 때\"]').closest('label').hidden"), 'PNG로 낼 때 켜면 PNG면 칸이 나와요')
    page.select_option('.dlg select[aria-label="형식"]', 'webp'); ok(P(page, "document.querySelector('.dlg [aria-label=\"PNG가 넘을 때\"]').closest('label').hidden"), 'WebP로 바꾸면 PNG면 칸은 숨어요')
    page.keyboard.press('Escape')
    name, path = export(); w, hh, size = look(path)
    ok(name == '잡음.png' and (w, hh) == (800, 600) and size > 300000, '끈 채로는 예전처럼 PNG 그대로', name, w, hh, size)
    name, path = export(**{'용량 맞추기': True, '용량 (MB 이하)': '0.3', 'PNG가 넘을 때': 'webp'}); w, hh, size = look(path)
    ok(name == '잡음.webp' and size <= 300000 and (w, hh) == (800, 600), 'PNG가 넘으면 WebP로 바꿔 0.3MB 안으로', name, size, w, hh)
    wait_toast(page, '용량은'); t = toasts(page)[-1]; ok('0.3MB 이하' in t and 'WebP로 바꿈' in t, '알림에 다 된 용량과 바꾼 것', t)
    cap = P(page, "__potato.settings.get('imgExport').cap"); ok(cap == {'on': True, 'mb': 0.3, 'png': 'webp'}, '고른 값을 기억해요', cap)
    clear_toasts(page)
    with page.expect_download() as dl: P(page, "__potato.run('file.export')")
    w, hh, size = look(dl.value.path()); ok(dl.value.suggested_filename == '잡음.webp' and size <= 300000, 'Ctrl+E도 같은 용량 맞추기', dl.value.suggested_filename, size)
    name, path = export(**{'PNG가 넘을 때': 'shrink'}); w, hh, size = look(path)
    ok(name == '잡음.png' and size <= 300000 and w < 800 and abs(w / hh - 800 / 600) < 0.02, 'PNG 그대로면 크기를 줄여서 맞춰요 (비율 그대로)', name, size, w, hh)
    wait_toast(page, '용량은'); ok('%로 줄임' in toasts(page)[-1], '알림에 줄인 크기', toasts(page)[-1])
    name, path = export(**{'형식': 'webp', '용량 (MB 이하)': '0.05'}); w, hh, size = look(path)
    ok(name == '잡음.webp' and size <= 50000, 'WebP는 화질을 낮춰(필요하면 크기도) 0.05MB 안으로', name, size, w, hh)
    name, path = export(**{'용량 맞추기': False, '형식': 'jpg'}); w, hh, size = look(path)
    ok(name == '잡음.jpg' and (w, hh) == (800, 600), '다시 끄면 크기 그대로', name, w, hh, size)
    done(br, page)


# ===== 3) 그림 저장 설정 창 =====
def s3(pw):
    br, page = start(pw, dl=True)
    P(page, MAKE, [['큰그림.png', 700, 500, 'noise', '']]); page.wait_for_function("__potato.state.project.canvases.length === 1")
    P(page, "__potato.run('file.saveCfg')"); page.wait_for_selector('.dlg >> text=그림 저장 설정')
    ok(not page.locator('.dlg [aria-label="용량 맞추기"]').is_checked(), '저장 설정도 처음에는 꺼짐')
    page.locator('.dlg [aria-label="용량 맞추기"]').check(); page.fill('.dlg [aria-label="용량 (MB 이하)"]', '0.2'); page.locator('.dlg [aria-label="용량 (MB 이하)"]').dispatch_event('change')
    ok(page.locator('.dlg [aria-label="PNG가 넘을 때"]').is_visible(), "'원래 형식'이면 PNG일 수 있어서 PNG면 칸이 나와요")
    page.select_option('.dlg [aria-label="PNG가 넘을 때"]', 'jpg'); page.click('.dlg-foot >> text=확인'); page.wait_for_timeout(100)
    ok(P(page, "__potato.settings.get('imgSave').cap") == {'on': True, 'mb': 0.2, 'png': 'jpg'}, '저장 설정에 남아요', P(page, "__potato.settings.get('imgSave')"))
    clear_toasts(page)
    with page.expect_download() as dl: P(page, "__potato.run('file.saveCur')")
    w, hh, size = P(page, LOOK + "(%s)" % list(open(dl.value.path(), 'rb').read()))
    ok(dl.value.suggested_filename == '큰그림.jpg' and size <= 200000 and (w, hh) == (700, 500), '저장: PNG가 넘으면 JPG로 바꿔 0.2MB 안으로', dl.value.suggested_filename, size, w, hh)
    wait_toast(page, '용량은'); ok('JPG로 바꿈' in toasts(page)[-1], '저장 알림에도 용량', toasts(page)[-1])
    done(br, page)


# ===== 4) 일괄 처리 =====
CUBE = 'LUT_3D_SIZE 2\n' + '\n'.join('%d %d %d' % (1 - r, 1 - g, 1 - b) for b in (0, 1) for g in (0, 1) for r in (0, 1)) + '\n'   # 색 뒤집기 필터


def s4(pw):
    br, page = start(pw, dl=True)
    I = P(page, MAKE, [['회색.png', 300, 200, 'gray', '#646464'], ['세로.png', 200, 300, 'gray', '#646464'], ['긴그림.png', 120, 5200, 'grad', ''], ['잡음1.png', 500, 400, 'noise', ''], ['잡음2.png', 400, 500, 'noise', ''], ['로고.png', 40, 20, 'logo', '']])
    P(page, "__potato.settings.set('room', 'batch')"); page.wait_for_selector('.batch-row')
    # 흰칠 AI 흉내: 가운데(25~75%)를 흰색으로
    P(page, """(() => { const A = __potato.batch.AI; A.packs = async () => true; A.cz = async c => { const m = document.createElement('canvas'); m.width = c.width; m.height = c.height; const g = m.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(c.width / 4, c.height / 4, c.width / 2, c.height / 2); return { found: 1, canvas: m }; }; return 1; })()""")
    flow = lambda: P(page, "document.querySelector('.batch-flow').textContent")
    ok(page.locator('input[data-k="adj.on"]').count() == 1 and not page.locator('input[data-k="adj.on"]').is_checked() and not page.locator('input[data-k="wm.on"]').is_checked() and not page.locator('input[data-k="cap.on"]').is_checked(), '처음에는 보정·워터마크·용량 맞추기가 모두 꺼짐')
    ok(page.locator('[data-k="fxPreview"]').count() == 0, '꺼져 있으면 미리 보기도 없어요')

    # a) 화면에서: 보정 켜고 밝기 +40, 워터마크 글자, 흰칠 → 흰칠은 하얀 그대로, 워터마크는 오른쪽 아래
    page.check('input[data-k="adj.on"]'); page.wait_for_selector('input[data-k="adj.bright"]')
    page.locator('input[data-k="adj.bright"]').fill('40'); page.locator('input[data-k="adj.bright"]').dispatch_event('change'); page.wait_for_timeout(100)
    ok(P(page, "__potato.settings.get('batch').adj.bright") == 40, '밝기 막대를 놓으면 설정에 남아요')
    page.check('input[data-k="wm.on"]'); page.wait_for_selector('input[data-k="wm.text"]')
    clear_toasts(page); P(page, "__potato.run('batch.run')"); wait_toast(page, '워터마크 글자를 적어 주세요')
    ok(P(page, "__potato.state.project.media.length") == 6, '워터마크가 비었으면 시작하지 않아요')
    page.fill('input[data-k="wm.text"]', 'WMWMWM'); page.locator('input[data-k="wm.text"]').dispatch_event('change'); page.wait_for_timeout(100)
    page.locator('input[data-k="wm.ts"]').fill('12'); page.locator('input[data-k="wm.ts"]').dispatch_event('change')
    page.locator('input[data-k="wm.op"]').fill('100'); page.locator('input[data-k="wm.op"]').dispatch_event('change'); page.wait_for_timeout(100)
    page.check('label.batch-row:has-text("자동 흰칠") input'); page.wait_for_timeout(100)
    if page.locator('label.batch-row:has-text("저장하기 전에 한 장씩 확인하기") input').is_checked(): page.uncheck('label.batch-row:has-text("저장하기 전에 한 장씩 확인하기") input')
    f = flow(); ok('보정 (밝기 +40)' in f and "워터마크 ('WMWMWM', 오른쪽 아래)" in f and f.index('보정') < f.index('워터마크') < f.index('원래대로'), '할 일 차례 글에 보정·워터마크', f)
    P(page, "ids => { __potato.picked.clear(); ids.forEach(i => __potato.picked.add(i)); }", [I['회색.png']]); P(page, SETB, {'from': 'picked'})
    page.wait_for_function("__potato.fit.fx.previewState().w === 300 && !__potato.fit.fx.previewState().busy"); page.wait_for_timeout(300)
    pv = P(page, "(() => { const c = document.querySelector('[data-k=fxPreview]'), g = c.getContext('2d'); return [c.width, c.height, [...g.getImageData(10, 10, 1, 1).data], __potato.fit.fx.previewState().text]; })()")
    ok(pv[:2] == [300, 200] and abs(pv[2][0] - 140) <= 4 and '회색.png' in pv[3], '미리 보기: 첫 그림에 밝기가 입혀져요', pv)
    P(page, "(() => { const e = document.querySelector('input[data-k=\"adj.bright\"]'); e.value = -40; e.dispatchEvent(new Event('input', { bubbles: true })); })()"); page.wait_for_timeout(400)   # 끄는 동안(놓기 전)에도 미리 보기가 바뀌어요
    pv2 = P(page, "[...document.querySelector('[data-k=fxPreview]').getContext('2d').getImageData(10, 10, 1, 1).data]")
    ok(abs(pv2[0] - 60) <= 4 and P(page, "__potato.settings.get('batch').adj.bright") == 40, '막대를 끄는 동안 미리 보기만 바뀌고 설정은 그대로', pv2)
    page.locator('input[data-k="adj.bright"]').fill('40'); page.locator('input[data-k="adj.bright"]').dispatch_event('change'); page.wait_for_timeout(100)
    R = run_bin(page, [I['회색.png'], I['세로.png']])
    for rid, (W, H) in zip(R, [(300, 200), (200, 300)]):
        px = P(page, PIX, [rid, [[5, 5], [W * 0.4, H * 0.4], [W * 0.26, H * 0.26]]])
        ok(abs(px['px'][0][0] - 140) <= 3 and px['px'][0][3] == 255, f'{W}×{H}: 밝기 +40 (100 → 140)', px)
        ok(px['px'][1][:3] == [255, 255, 255] and px['px'][2][:3] == [255, 255, 255], f'{W}×{H}: 흰칠은 보정 뒤에 얹어서 하얀 그대로', px)
        S = min(W, H); br_n = P(page, COUNT, [rid, [W // 2, int(H * 0.8), W // 2, H - int(H * 0.8)], 'r > 230 && g > 230 && b > 230'])
        tl_n = P(page, COUNT, [rid, [0, 0, W // 4, H // 4], 'Math.abs(r - 140) > 4'])
        ok(br_n > S * 0.5 and tl_n == 0, f'{W}×{H}: 워터마크는 오른쪽 아래에만', br_n, tl_n)
    # 여백: 글자 맨 오른쪽 아래 끝은 짧은 쪽의 3% 안쪽
    edge = P(page, COUNT, [R[0], [300 - 5, 0, 5, 200], 'r > 230 && g > 230 && b > 230']); ok(edge == 0, '여백(3%) 만큼 떨어져요', edge)

    # b) 차례: 워터마크는 흰칠 위에 (가운데에 크게) · 진하기 50%
    P(page, SETB, {'wm': {**P(page, "__potato.settings.get('batch').wm"), 'pos': 'mc', 'ts': 14, 'op': 50, 'color': '#000000', 'line': False}})
    R = run_bin(page, [I['회색.png']])
    n_dark = P(page, COUNT, [R[0], [75, 50, 150, 100], 'r < 200 && Math.abs(r - g) < 3'])
    n_white = P(page, COUNT, [R[0], [75, 50, 150, 100], 'r === 255 && g === 255 && b === 255'])
    mid = P(page, COUNT, [R[0], [75, 50, 150, 100], 'r > 100 && r < 160'])
    ok(n_dark > 200 and n_white > 2000 and mid > 200, '워터마크는 흰칠 위에 반쯤 비쳐 얹혀요 (흰칠 → 워터마크 차례)', n_dark, n_white, mid)

    # c) 9곳: 왼쪽 위
    P(page, SETB, {'cz': False, 'wm': {**P(page, "__potato.settings.get('batch').wm"), 'pos': 'tl', 'op': 100, 'color': '#ffffff', 'line': True}})
    page.wait_for_selector('button[data-k="wm.pos.tl"].on')
    R = run_bin(page, [I['회색.png']])
    tl = P(page, COUNT, [R[0], [0, 0, 150, 50], 'r > 230']); brr = P(page, COUNT, [R[0], [150, 150, 150, 50], 'r > 230'])
    ok(tl > 100 and brr == 0, '왼쪽 위를 고르면 왼쪽 위에', tl, brr)

    # d) 프리셋(흑백 진하게: 또렷하게 → 그래픽카드) + 긴 그림(5200 > 4096)은 조각조각 계산해도 이음매가 없어요
    P(page, SETB, {'wm': {**P(page, "__potato.settings.get('batch').wm"), 'on': False}, 'adj': {'on': True, 'bright': 0, 'contrast': 0, 'sat': 0, 'temp': 0, 'look': '흑백 진하게', 'lookV': dict(sat=-100, contrast=18, clarity=30, curve=[0, 0.2, 0.5, 0.82, 1]), 'lut': '', 'lutN': '', 'lutA': 100}})
    ok('보정 (흑백 진하게)' in flow(), '차례 글에 프리셋 이름', flow())
    R = run_bin(page, [I['긴그림.png']])
    col = P(page, """async id => { const b = await __potato.store.mediaBlob(id), bmp = await createImageBitmap(b), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
      const d = g.getImageData(60, 0, 1, bmp.height).data, v = []; for (let i = 0; i < d.length; i += 4) v.push([d[i], d[i + 1], d[i + 2], d[i + 3]]); return { h: bmp.height, v }; }""", R[0])
    v = col['v']; gray = all(abs(p[0] - p[1]) <= 2 and abs(p[1] - p[2]) <= 2 and p[3] == 255 for p in v)
    jumps = [(y, v[y][0], v[y + 1][0]) for y in range(len(v) - 1) if abs(v[y + 1][0] - v[y][0]) > 4]
    ok(col['h'] == 5200 and gray, '긴 그림도 끝까지 흑백 (빈 곳 없이)', col['h'], [p for p in v if not (abs(p[0] - p[1]) <= 2 and p[3] == 255)][:5])
    ok(not jumps and v[100][0] < v[2600][0] < v[5100][0], '조각 이음매(4096 부근)에 끊김이 없어요', jumps[:5], v[100], v[2600], v[5100])

    # e) 필터 파일(.cube) 넣기 → 내 필터 목록에도, 색 뒤집기 100 → 155
    P(page, SETB, {'adj': {'on': True}})
    cube = os.path.join(TMP, '뒤집기.cube'); open(cube, 'w').write(CUBE)
    page.wait_for_selector('select[data-k="adj.lut"]'); page.click('.batch-room h2')   # 파일 고르기 창은 사람이 누른 뒤에만 떠요
    with page.expect_file_chooser() as fc: page.select_option('select[data-k="adj.lut"]', '+file')
    fc.value.set_files(cube); page.wait_for_function("(__potato.settings.get('batch').adj || {}).lut")
    ok(P(page, "(__potato.settings.get('adjLuts') || []).map(x => x.name)") == ['뒤집기'] and '필터 뒤집기' in flow(), '필터 파일이 내 필터 목록과 차례 글에', flow())
    R = run_bin(page, [I['회색.png']]); px = P(page, PIX, [R[0], [[5, 5]]])
    ok(abs(px['px'][0][0] - 155) <= 3, '필터 파일로 색이 뒤집혀요 (100 → 155)', px)
    page.locator('input[data-k="adj.lutA"]').fill('50'); page.locator('input[data-k="adj.lutA"]').dispatch_event('change'); page.wait_for_timeout(100)
    R = run_bin(page, [I['회색.png']]); px = P(page, PIX, [R[0], [[5, 5]]])
    ok(abs(px['px'][0][0] - 128) <= 4, '세기 50%면 반쯤 (100 → 약 128)', px)

    # f) 그림 워터마크: 파일에서 고르기 → 보관함에 숨겨 두고, 오른쪽 아래에 빨간 로고 / 보관함에서 고르기
    P(page, SETB, {'adj': {'on': False}, 'wm': {'on': True, 'kind': 'img', 'op': 100, 'is': 30, 'pos': 'br', 'margin': 0}})
    page.wait_for_selector('[data-k="wm.pickFile"]')
    logo = os.path.join(TMP, 'logo.png'); open(logo, 'wb').write(bytes(P(page, "(async () => { const c = document.createElement('canvas'); c.width = 40; c.height = 20; const g = c.getContext('2d'); g.fillStyle = '#00ff00'; g.fillRect(0, 0, 40, 20); return [...new Uint8Array(await (await new Promise(r => c.toBlob(r))).arrayBuffer())]; })()")))
    m0 = P(page, "__potato.state.project.media.length")
    with page.expect_file_chooser() as fc: page.click('[data-k="wm.pickFile"]')
    fc.value.set_files(logo); page.wait_for_function("(__potato.settings.get('batch').wm || {}).img")
    wid = P(page, "__potato.settings.get('batch').wm.img"); ok(P(page, "id => (__potato.state.project.media.find(m => m.id === id) || {}).hidden", wid) is True and P(page, "__potato.state.project.media.length") == m0 + 1, '파일에서 고른 로고는 보관함에 숨겨 둬요')
    R = run_bin(page, [I['회색.png']]); px = P(page, PIX, [R[0], [[299, 199], [300 - 30, 200 - 10], [5, 5], [300 - 61, 199]]])
    ok(px['px'][0][:3] == [0, 255, 0] and px['px'][1][:3] == [0, 255, 0] and abs(px['px'][2][0] - 100) <= 2 and abs(px['px'][3][0] - 100) <= 2, '로고(짧은 쪽의 30% 폭)가 여백 0으로 오른쪽 아래에', px)
    page.click('[data-k="wm.pickBin"]'); page.wait_for_selector('.dlg >> text=워터마크로 얹을 그림 고르기'); page.click('.dlg button[aria-label="로고.png"]')
    page.wait_for_function("id => __potato.settings.get('batch').wm.img === id", arg=I['로고.png'])
    R = run_bin(page, [I['세로.png']]); px = P(page, PIX, [R[0], [[199, 299]]]); ok(px['px'][0][:3] == [255, 0, 0], '보관함에서 고른 그림도 얹혀요', px)

    # g) 바둑판: 긴 그림 위·가운데·아래 모두에, 빨리
    P(page, SETB, {'wm': {'on': True, 'kind': 'text', 'text': 'TILE', 'ts': 20, 'op': 100, 'color': '#ffffff', 'line': False, 'tile': True}})
    ok("워터마크 ('TILE', 바둑판)" in flow(), '차례 글에 바둑판', flow())
    R = run_bin(page, [I['긴그림.png']])
    parts = [P(page, COUNT, [R[0], [0, y, 120, 1000], 'r === 255 && g === 255 && b === 255']) for y in (0, 2100, 4200)]
    ok(all(p > 100 for p in parts), '바둑판은 그림 전체에 여러 번', parts)

    # h) 용량 맞추기: WebP 50KB → 넘는 것만 화질을 낮춰서, 모두 20KB 이하. 알림에 가장 큰 것
    P(page, SETB, {'wm': {'on': False}, 'fmt': 'image/webp', 'q': 92, 'cap': {'on': True, 'mb': 0.05, 'png': 'shrink'}})
    page.wait_for_selector('input[data-k="cap.on"]:checked'); ok(page.locator('[data-k="cap.png"]').count() == 0, 'WebP로 낼 때는 PNG면 칸이 없어요')
    ok(flow().endswith('WebP 화질 92 → 0.05MB 이하 → NAI 정보 지우기 → 보관함 새 폴더로'), '차례 글에 용량', flow())
    clear_toasts(page); R = run_bin(page, [I['잡음1.png'], I['잡음2.png'], I['회색.png']])
    sz = [P(page, PIX, [r, []]) for r in R]
    ok(all(x['size'] <= 50000 and x['type'] == 'image/webp' for x in sz) and sz[2]['w'] == 300 and sz[0]['size'] > 50000 * 0.6, '모두 50KB 이하, 너무 많이 줄이지도 않아요 (작은 그림은 크기 그대로)', [(x['size'], x['w'], x['type']) for x in sz])
    wait_toast(page, '모두 0.05MB 이하예요'); t = toasts(page)[-1]; ok('가장 큰 것' in t and '화질을 낮춘 것' in t, '알림에 가장 큰 것과 낮춘 수', t)
    # 손대지 않는 그림: 용량 안이면 파일 그대로, 넘으면 PNG → WebP로 바꿔서
    P(page, SETB, {'fmt': 'same', 'cap': {'on': True, 'mb': 5, 'png': 'webp'}})
    R = run_bin(page, [I['잡음1.png']]); a = P(page, PIX, [R[0], []]); b0 = P(page, PIX, [I['잡음1.png'], []])
    ok(a['size'] == b0['size'] and a['name'] == '잡음1.png', '용량 안이면 원래 파일 그대로', a, b0)
    P(page, SETB, {'cap': {'on': True, 'mb': 0.05, 'png': 'webp'}}); page.wait_for_selector('select[data-k="cap.png"]')
    R = run_bin(page, [I['잡음1.png']]); a = P(page, PIX, [R[0], []])
    ok(a['size'] <= 50000 and a['name'] == '잡음1.webp' and a['type'] == 'image/webp', '넘으면 고른 대로 WebP로 바꿔서 (이름 끝도)', a)
    P(page, SETB, {'cap': {'on': True, 'mb': 0.05, 'png': 'shrink'}})
    R = run_bin(page, [I['잡음1.png']]); a = P(page, PIX, [R[0], []])
    ok(a['size'] <= 50000 and a['name'] == '잡음1.png' and a['w'] < 500, 'PNG 그대로면 크기를 줄여서', a)
    # 파일로 저장해도 같은 이름 끝 (ZIP)
    P(page, SETB, {'cap': {'on': True, 'mb': 0.05, 'png': 'webp'}, 'out': 'file'})
    P(page, "ids => { __potato.picked.clear(); ids.forEach(i => __potato.picked.add(i)); }", [I['잡음1.png'], I['잡음2.png']])
    import zipfile
    with page.expect_download() as dl: P(page, "__potato.run('batch.run')")
    z = zipfile.ZipFile(dl.value.path()); ok(sorted(z.namelist()) == ['잡음1.webp', '잡음2.webp'] and all(z.getinfo(n).file_size <= 50000 for n in z.namelist()), 'ZIP에도 바뀐 이름 끝과 용량', z.namelist())

    # i) 내 방법에 담기 → 바꾼 뒤 불러오면 그대로. 옛 방법(이 값이 없는 것)은 모두 꺼짐
    P(page, SETB, {'adj': {'on': True, 'bright': 25}, 'wm': {'on': True, 'text': '@me'}, 'cap': {'on': True, 'mb': 1.5}})
    page.click('.batch-recipe >> text=저장…'); page.fill('.dlg input', '올리기용'); page.keyboard.press('Enter')
    page.wait_for_function("(__potato.settings.get('batchRecipes') || []).length === 1")
    rc = P(page, "__potato.settings.get('batchRecipes')[0].opts")
    ok(rc['adj']['bright'] == 25 and rc['wm']['text'] == '@me' and rc['cap']['mb'] == 1.5, '내 방법에 보정·워터마크·용량이 담겨요', rc.get('adj'), rc.get('wm'), rc.get('cap'))
    P(page, SETB, {'adj': {'on': False}, 'wm': {'on': False}, 'cap': {'on': False}})
    page.select_option('select[data-k="recipe"]', P(page, "__potato.settings.get('batchRecipes')[0].id")); page.wait_for_timeout(150)
    b = P(page, "__potato.settings.get('batch')"); ok(b['adj']['on'] and b['adj']['bright'] == 25 and b['wm']['text'] == '@me' and b['cap'].get('on') and b['cap']['mb'] == 1.5 and P(page, "document.querySelector('select[data-k=recipe]').selectedOptions[0].textContent") == '올리기용', '불러오면 그대로 (바꾼 것 없음)', b.get('adj'), b.get('cap'))
    # 옛 방법 = 지금 방법에서 보정·워터마크·용량 칸만 뺀 것 (이 기능 전에 저장한 방법)
    P(page, "(() => { const r = __potato.settings.get('batchRecipes')[0], o = { ...r.opts, fmt: 'image/jpeg', q: 80, size: 'wide', sv: 720, out: 'file' }; delete o.adj; delete o.wm; delete o.cap; __potato.settings.set('batchRecipes', [{ id: 'old1', name: '옛 방법', at: 1, opts: o }]); })()")
    page.select_option('select[data-k="recipe"]', 'old1'); page.wait_for_timeout(150)
    f = flow(); ok(f == '폭 720 → JPG 화질 80 → NAI 정보 지우기 → 파일로' and not page.locator('input[data-k="adj.on"]').is_checked() and not page.locator('input[data-k="cap.on"]').is_checked(), '옛 방법은 보정·워터마크·용량 맞추기 없이 예전 그대로', f)
    ok(P(page, "document.querySelector('select[data-k=recipe]').selectedOptions[0].textContent") == '옛 방법', '옛 방법도 바꾼 것 없음으로 보여요')
    done(br, page)


# ===== 5) 옛 설정: 'fit'(긴 쪽 줄이기 숫자)이 남은 설정은 예전처럼 긴 쪽 맞추기로, 새 값은 다시 열어도 그대로 =====
def s5(pw):
    br, page = start(pw)
    P(page, "__potato.settings.set('batch', { fit: 1024, strip: false })"); page.wait_for_timeout(100)
    P(page, "__potato.settings.set('room', 'batch')"); page.wait_for_selector('.batch-row')
    f = P(page, "document.querySelector('.batch-flow').textContent")
    ok(f == '긴 쪽 1024 → 원래대로 → NAI 정보 남기기 → 파일로' and not page.locator('input[data-k="cap.on"]').is_checked(), "옛 'fit' 숫자는 긴 쪽 맞추기 (용량 맞추기와 섞이지 않아요)", f)
    page.check('input[data-k="cap.on"]'); page.check('input[data-k="wm.on"]'); page.fill('input[data-k="wm.text"]', 'abc'); page.locator('input[data-k="wm.text"]').dispatch_event('change'); page.wait_for_timeout(200)
    page.wait_for_function("__potato.state.saved !== false"); page.wait_for_timeout(600)
    page.reload(); page.wait_for_function("window.__potato && __potato.store && __potato.batch"); page.wait_for_selector('.batch-row')
    f = P(page, "document.querySelector('.batch-flow').textContent")
    ok(f == "긴 쪽 1024 → 워터마크 ('abc', 오른쪽 아래) → 원래대로 → 5MB 이하 → NAI 정보 남기기 → 파일로", '다시 켜도 워터마크·용량 맞추기가 그대로', f)
    done(br, page)


import sys
ONLY = sys.argv[1:]   # 'python3 -I tests/batchfit.py s2 s4'처럼 몇 개만
with sync_playwright() as pw:
    for f in (s1, s2, s3, s4, s5):
        if ONLY and f.__name__ not in ONLY: continue
        print(f.__name__, flush=True)
        try: f(pw)
        except Exception as e:
            import traceback; traceback.print_exc(); FAIL.append(f.__name__ + ': ' + str(e)[:300])
if FAIL:
    print('틀림', len(FAIL), FAIL); raise SystemExit(1)
print('batchfit: 모두 통과')
