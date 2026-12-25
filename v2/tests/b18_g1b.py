# 베타 17 검수 고침 2차 시험 (이미지 저장·내보내기 묶음)  (python3 -I tests/b18_g1b.py)
# 2) 바로 저장: 빈 폴더에서 처음 켜도 두 번째부터 멈추지 않아요 (앱이 써 둔 파일은 묻지 않고 덮어요). 용량 맞추기 WebP와 같이 켜도 계속 돌아요.
#    원래 그림을 덮는 바로 저장은 기다리고, 손으로 '덮어쓰기'를 한 번 고르면 다시 돌아요. '..' 폴더 이름을 뺀 것은 '번호를 붙였어요'라고 하지 않아요
# 69) 메뉴 → 창 → 확인 창: 초점이 확인 창 밖(메뉴 단추)으로 새지 않아요   32) 보관함에서 연 너무 큰 그림도 물어요, 붓은 알림 한 번(화면 오류 없음)
# 45) '여러 크기·형식으로 내보내기'도 막힌 것만 빼고 나머지는 내보내요   106) 저장 안 한 그림판을 닫을 때 '저장하고 닫기'
import base64, io, json, os, struct, sys, tempfile, zipfile, zlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))


def ok(c, what, *more):   # 하나가 틀려도 끝까지 보고 마지막에 한꺼번에 알려요
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:700] for m in more]), flush=True)
    if not c: FAIL.append(what)


def png_raw(w, h, rows):
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, 1)) + chunk(b'IEND', b'')


def solid(w, h, rgba):
    return png_raw(w, h, (b'\x00' + bytes(rgba) * w) * h)


def noise(w, h, seed=1):   # 잘 줄지 않는 그림 (알파는 모두 255)
    import random
    r = random.Random(seed); rows = bytearray()
    for y in range(h):
        line = r.randbytes(w * 3)
        rows += b'\x00' + b''.join(line[i:i + 3] + b'\xff' for i in range(0, w * 3, 3))
    return png_raw(w, h, bytes(rows))


SMALL = solid(300, 200, (200, 60, 40, 255))
BIGN = noise(900, 900, seed=5)     # 용량 맞추기 WebP로 크기까지 줄어드는 그림
MID = noise(500, 500, seed=9)      # 용량 맞추기 'PNG 그대로 줄이기'로 크기가 줄어드는 그림
WIDE = solid(66000, 8, (10, 200, 90, 255))   # 브라우저가 그릴 수 없는 그림 (한 변 65535 넘음)
TALL = noise(64, 17000, seed=3)    # WebP로 원래 크기는 못 만드는 긴 그림 (반으로 줄이면 돼요)
bz = io.BytesIO()
with zipfile.ZipFile(bz, 'w') as z: z.writestr(zipfile.ZipInfo('evil.png'), solid(8, 8, (1, 2, 3, 255)))   # 보관함에는 'dots' 폴더 안에 들어가요
ZIPB = bz.getvalue()

# 메모리 속 가짜 폴더 (showDirectoryPicker). SIZED면 파일 크기·내용을 읽을 수 있어요(실제 브라우저처럼), 아니면 이름만 (검증자가 쓴 모양)
# FS = 경로 → 내용, WN = 경로 → 쓴 횟수
FAKE = """sized => { window.FS = {}; window.DIRS = {}; window.WN = {};
  const dir = path => ({ kind: 'directory', name: path.split('/').pop(), __p: path, async isSameEntry(o) { return !!o && o.__p === path; },
    async getDirectoryHandle(n, o) { if (!n || n === '.' || n === '..') throw new TypeError('이상한 이름 ' + n); const p = path + '/' + n; if (!DIRS[p]) { if (!(o && o.create)) throw new DOMException('없어요', 'NotFoundError'); DIRS[p] = 1; } return dir(p); },
    async getFileHandle(n, o) { const p = path + '/' + n; if (DIRS[p]) throw new DOMException('폴더예요', 'TypeMismatchError');
      if (!(p in FS)) { if (!(o && o.create)) throw new DOMException('없어요', 'NotFoundError'); FS[p] = null; }
      const fh = { kind: 'file', name: n, async createWritable() { const parts = []; return { async write(b) { parts.push(b); }, async close() { FS[p] = new Uint8Array(await new Blob(parts).arrayBuffer()); WN[p] = (WN[p] || 0) + 1; } }; } };
      if (sized) fh.getFile = async () => new File([FS[p] || new Uint8Array()], n);
      return fh; },
    async queryPermission() { return 'granted'; }, async requestPermission() { return 'granted'; } });
  window.showDirectoryPicker = async () => dir('내 그림'); }"""
B64 = lambda b: base64.b64encode(b).decode()
def put_file(page, name, data):   # 페이지 안에 File 하나 (window.__F[name])
    P(page, "([n, b]) => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); (window.__F = window.__F || {})[n] = new File([u], n, { type: n.endsWith('.zip') ? 'application/zip' : 'image/png' }); }", [name, B64(data)])
def write_fs(page, path, data):
    P(page, "([p, b]) => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); FS[p] = u; }", [path, B64(data)])
def read(page, path):
    return base64.b64decode(P(page, "(p => { const u = FS[p] || new Uint8Array(); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); })('%s')" % path))
wn = lambda page, p: P(page, "p => WN[p] || 0", p)
chip = lambda page: P(page, "(() => { const b = document.querySelector('.doc-unsaved'); return b ? b.textContent + ' | ' + b.title : ''; })()")
toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent)")
def clear_toasts(page): P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
def wait_toast(page, text, ms=30000):
    page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)
def nudge(page, n=None):   # 그림판 하나를 조금 옮겨요 (고친 것)
    P(page, "n => { const p = __potato.state.project, c = n ? p.canvases.find(c => c.name === n) : p.canvases[0]; c.layers[0].x += 1; __potato.store.commit('시험: 옮기기'); }", n)
def errlog(page): return P(page, "(() => { const k = Object.keys(localStorage).find(k => k.endsWith('.errlog')); return k ? JSON.parse(localStorage.getItem(k)).map(r => r.where + ' | ' + r.msg) : []; })()")
def pick_target(page):   # 그림 저장 설정 창에서 폴더를 고르고 '확인'
    P(page, "__potato.run('file.saveCfg')"); page.wait_for_selector('.dlg >> text=그림 저장 설정')
    page.locator('.dlg .save-where').locator('xpath=following-sibling::button[1]').click(); page.wait_for_function("!!__potato.state.project.saveTo"); page.wait_for_timeout(300); page.click('.dlg-foot >> text=확인'); page.wait_for_timeout(150)   # '폴더 고르기…' 또는 '바꾸기…'
def save_opt(page, **o):
    P(page, "o => __potato.settings.set('imgSave', { fmt: 'same', q: 92, k: 1, meta: 'keep', suffix: '', clash: 'over', dirs: false, auto: false, ...o })", o)


def start(pw, dl=False):
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1366, 'height': 800}, accept_downloads=dl); page = ctx.new_page(); page.set_default_timeout(30000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e)[:300])); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.files && __potato.fit")
    P(page, "__potato.settings.set('room', 'image')"); P(page, "__potato.image.save.AUTO.ms = 200")
    return br, page


def open_new(page, name, data):
    n0 = P(page, "__potato.state.project.canvases.length"); put_file(page, name, data)
    P(page, "async n => { await __potato.image.importFiles([window.__F[n]], { asNew: true }); }", name)
    page.wait_for_function("n => __potato.state.project.canvases.length > n", arg=n0, timeout=60000); page.wait_for_timeout(200)


# ===== 1) 바로 저장이 멈추지 않아요 (2) =====
def s1(pw):
    print('1) 바로 저장: 빈 폴더에서 처음 켜기 (파일 크기를 못 읽는 폴더)')
    br, page = start(pw); P(page, FAKE, False); open_new(page, '배경.png', SMALL)
    save_opt(page, auto=True); pick_target(page)
    got = []
    for i in range(3):
        nudge(page)
        try: page.wait_for_function("n => (WN['내 그림/배경.png'] || 0) >= n && !document.querySelector('.doc-unsaved')", arg=i + 1, timeout=15000)
        except Exception: pass
        got.append([wn(page, '내 그림/배경.png'), chip(page)])
    ok([g[0] for g in got] == [1, 2, 3] and not any('!' in g[1] for g in got), '바로 저장이 고칠 때마다 계속 써요 (두 번째부터 멈추지 않아요)', got)
    ok(page.locator('.dlg').count() == 0, '묻는 창도 뜨지 않아요')
    mine = P(page, "Object.keys(__potato.state.project.saveTo.mine || {})"); ok(mine == ['배경.png'], '앱이 쓴 파일은 저장할 곳에 적어 둬요 (다시 켜도 이어져요)', mine)
    P(page, "__potato.settings.set('imgSave', { ...__potato.settings.get('imgSave'), auto: false })"); pick_target(page)
    ok(P(page, "Object.keys(__potato.state.project.saveTo.mine || {})") == ['배경.png'], '같은 폴더를 다시 고르면 (허락을 다시 받을 때 등) 앱이 쓴 파일 목록은 그대로')
    P(page, "__potato.settings.set('imgSave', { ...__potato.settings.get('imgSave'), auto: true })")
    # 앱이 쓰지 않은 같은 이름의 파일이 있으면: 처음 한 번은 손으로 저장할 때 물어요 (바로 저장은 기다려요)
    open_new(page, '남의것.png', SMALL); write_fs(page, '내 그림/남의것.png', b'not mine'); nudge(page, '남의것')
    page.wait_for_function("(document.querySelector('.doc-unsaved') || {}).title?.includes('덮어쓰기 확인을 기다려요')", timeout=15000)
    ok(read(page, '내 그림/남의것.png') == b'not mine', '앱이 쓰지 않은 같은 이름의 파일은 바로 저장이 덮지 않아요', chip(page))
    # 41 덤: 보관함 폴더 이름의 '..'을 뺀 것은 '번호를 붙였어요'가 아니에요
    P(page, "__potato.settings.set('imgSave', { ...__potato.settings.get('imgSave'), auto: false, dirs: true })")
    put_file(page, 'dots.zip', ZIPB)
    P(page, "async () => { const items = await __potato.files.expandItems([{ file: window.__F['dots.zip'], dir: '' }]); await __potato.image.importList(items, { asNew: true }); }")
    page.wait_for_function("__potato.state.project.canvases.some(c => c.name === 'evil')", timeout=20000)
    P(page, "(() => { const p = __potato.state.project, c = p.canvases.find(c => c.name === 'evil'), m = p.media.find(m => m.id === c.src); p.folders.find(f => f.id === m.folder).name = '..'; p.activeCanvas = c.id; __potato.store.commit('시험: 폴더 이름'); })()")
    nudge(page, 'evil'); clear_toasts(page); P(page, "__potato.run('file.saveCur')"); wait_toast(page, "그림 1장('evil.png')")
    t = [x for x in toasts(page) if 'evil.png' in x][0]
    ok(read(page, '내 그림/evil.png') and '번호를 붙였어요' not in t, "'..'을 뺀 이름으로 고른 폴더 안에 쓰고, 번호를 붙였다고 하지 않아요", t, P(page, "Object.keys(FS)"))
    # 106: 저장 안 한 그림판을 닫을 때 '저장하고 닫기'
    P(page, "__potato.settings.set('imgSave', { ...__potato.settings.get('imgSave'), dirs: false })")
    open_new(page, '닫기.png', SMALL); nudge(page, '닫기'); P(page, "__potato.run('canvas.close')"); page.wait_for_selector('.dlg >> text=그림판 닫기')
    bs = P(page, "[...document.querySelectorAll('.dlg-foot button')].map(b => b.textContent)")
    ok(bs == ['취소', '저장하고 닫기', '그림판 닫기'], "106: 저장 안 한 그림판이면 '저장하고 닫기'가 있어요", bs)
    clear_toasts(page); page.click('.dlg-foot >> text=저장하고 닫기'); wait_toast(page, "그림 1장('닫기.png')")
    page.wait_for_function("!__potato.state.project.canvases.some(c => c.name === '닫기')", timeout=10000)
    ok(read(page, '내 그림/닫기.png')[:4] == b'\x89PNG', '106: 저장한 뒤 닫아요')
    P(page, "__potato.image.showCanvas(__potato.state.project.canvases.find(c => c.name === '배경').id)")
    P(page, "__potato.run('canvas.close')"); page.wait_for_selector('.dlg >> text=그림판 닫기')
    bs = P(page, "[...document.querySelectorAll('.dlg-foot button')].map(b => b.textContent)"); ok(bs == ['취소', '그림판 닫기'], '106: 저장한 그림판은 닫기만', bs)
    page.click('.dlg-foot >> text=취소')
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


def s2(pw):
    print('2) 바로 저장 + 용량 맞추기 WebP (크기도 줄어요)')
    br, page = start(pw); P(page, FAKE, True); write_fs(page, '내 그림/큰.png', BIGN); open_new(page, '큰.png', BIGN)
    save_opt(page, auto=True, meta='strip', cap={'on': True, 'mb': 0.15, 'png': 'webp'}); pick_target(page)
    got = []
    for i in range(3):
        nudge(page)
        try: page.wait_for_function("n => (WN['내 그림/큰.webp'] || 0) >= n && !document.querySelector('.doc-unsaved')", arg=i + 1, timeout=40000)
        except Exception: pass
        got.append([wn(page, '내 그림/큰.webp'), chip(page)])
    ok([g[0] for g in got] == [1, 2, 3] and not any('!' in g[1] for g in got), '바로 저장이 .webp를 고칠 때마다 다시 써요 (멈추지 않아요)', got)
    ok(read(page, '내 그림/큰.png') == BIGN and wn(page, '내 그림/큰.png') == 0 and page.locator('.dlg').count() == 0, '원래 PNG는 그대로, 묻는 창도 없어요')
    sz = len(read(page, '내 그림/큰.webp')); ok(0 < sz <= 150000, '용량에 맞춘 WebP예요', sz)
    P(page, "__potato.store.saveNow()"); page.reload(); page.wait_for_function("window.__potato && __potato.image && __potato.store && __potato.state.project.canvases.length === 1")
    mine = P(page, "__potato.state.project.saveTo.mine"); ok(mine == {'큰.webp': sz}, '다시 켜도 앱이 쓴 파일(이름·크기)을 기억해요', mine)
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


def s3(pw):
    print('3) 원래 그림을 덮는 바로 저장은 기다리고, 손으로 덮어쓰기를 한 번 고르면 다시 돌아요')
    br, page = start(pw); P(page, FAKE, True); write_fs(page, '내 그림/잡음.png', MID); open_new(page, '잡음.png', MID)
    save_opt(page, auto=True, cap={'on': True, 'mb': 0.3, 'png': 'shrink'}); pick_target(page)
    nudge(page); page.wait_for_function("(document.querySelector('.doc-unsaved') || {}).title?.includes('덮어쓰기 확인을 기다려요')", timeout=40000)
    ok(read(page, '내 그림/잡음.png') == MID, '원래 그림을 줄여서 덮는 바로 저장은 하지 않고 기다려요', chip(page))
    page.click('.doc-unsaved'); page.wait_for_selector('.dlg >> text=원래 파일을 덮어쓸까요?', timeout=40000)
    t = page.inner_text('.dlg'); ok('크기를 줄인 그림' in t, '손으로 저장하면 크기가 줄어든다고 물어요', t)
    clear_toasts(page); page.click('.dlg-foot >> text=덮어쓰기'); wait_toast(page, "그림 1장('잡음.png')", 40000)
    n0 = wn(page, '내 그림/잡음.png'); got = []
    for i in range(2):
        nudge(page)
        try: page.wait_for_function("n => (WN['내 그림/잡음.png'] || 0) >= n && !document.querySelector('.doc-unsaved')", arg=n0 + i + 1, timeout=40000)
        except Exception: pass
        got.append([wn(page, '내 그림/잡음.png'), chip(page)])
    ok([g[0] for g in got] == [n0 + 1, n0 + 2] and not any('!' in g[1] for g in got) and page.locator('.dlg').count() == 0, "'덮어쓰기'를 한 번 고른 뒤에는 바로 저장이 다시 돌아요", n0, got)
    ok(P(page, "__potato.settings.get('imgSave').overOk") == ['over'], "'다음부터 묻지 않기'를 안 골랐으니 크기 줄이는 덮어쓰기는 기억하지 않아요 (다른 원래 그림이면 또 물어요)", P(page, "__potato.settings.get('imgSave').overOk"))
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


# ===== 4) 초점·큰 그림·여러 크기 내보내기 (69·32·45) =====
AE = "(() => { const a = document.activeElement; if (!a || a === document.body) return 'BODY'; const d = a.closest('.dlg'); return (d ? '[' + d.getAttribute('aria-label') + '] ' : '[밖] ') + a.className + ' ' + (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 20); })()"
def s4(pw):
    print('4) 메뉴 → 창 → 확인 창 초점, 너무 큰 그림, 여러 크기 내보내기')
    br, page = start(pw, dl=True); P(page, "window.showDirectoryPicker = undefined"); downs = []; page.on('download', lambda d: downs.append(d))
    open_new(page, '가.png', SMALL)
    P(page, "() => __potato.sel.selFor(__potato.store.canvasOf())"); P(page, "() => __potato.sel.selRect('new', 10, 10, 100, 80)")
    P(page, "async () => { await __potato.image.selmore.saveSel('가'); await __potato.image.selmore.saveSel('나'); }")
    page.locator('.mb-item', has_text='고르기').first.focus(); page.keyboard.press('Enter'); page.wait_for_selector('.menu')
    for _ in range(60):
        if '저장한 고른 곳 불러오기' in P(page, AE): break
        page.keyboard.press('ArrowDown')
    page.keyboard.press('Enter'); page.wait_for_selector('.dlg >> text=저장한 고른 곳 불러오기')
    page.locator('.dlg-foot .btn.danger').focus(); page.keyboard.press('Enter'); page.wait_for_selector('.dlg[aria-label="저장한 고른 곳 지우기"]')
    f = P(page, AE); ok(f.startswith('[저장한 고른 곳 지우기]'), '69: 창에서 연 확인 창으로 초점이 가요 (메뉴 단추로 새지 않아요)', f)
    page.keyboard.press('Escape'); page.wait_for_timeout(200)
    f2 = P(page, AE); ok(page.locator('.dlg').count() == 0 and page.locator('.menu').count() == 0 and 'mb-item' in f2 and '고르기' in f2, "69: 확인 창을 닫으면 '고르기' 메뉴 단추로 돌아가요 (메뉴는 열리지 않아요)", f2)
    page.keyboard.press('Enter'); page.wait_for_selector('.menu'); page.keyboard.press('Escape'); page.wait_for_timeout(100)   # 이어서 키보드로 메뉴를 열 수 있어요
    # 32: 보관함에서 여는 너무 큰 그림도 물어요
    put_file(page, '넓은그림.png', WIDE); P(page, "async () => { await __potato.image.importFiles([window.__F['넓은그림.png']], { lib: true }); }")
    page.wait_for_function("__potato.state.project.media.some(m => m.w === 66000)", timeout=60000)
    mid = P(page, "__potato.state.project.media.find(m => m.w === 66000).id"); n0 = P(page, "__potato.state.project.canvases.length")
    P(page, "id => { __potato.image.openMedias([id]); }", mid); page.wait_for_selector('.dlg >> text=너무 큰 그림이에요', timeout=30000)
    ok(P(page, "__potato.state.project.canvases.length") == n0, '32: 보관함에서 새 그림판으로 열 때도 열기 전에 물어요')
    page.click('.dlg-foot >> text=줄여서 열기'); page.wait_for_function("n => __potato.state.project.canvases.length > n", arg=n0, timeout=60000)
    c = P(page, "(() => { const c = __potato.state.project.canvases.at(-1); return [c.name, c.w, c.h]; })()"); ok(c == ['넓은그림 (줄임)', 32767, 4], '32: 줄인 그림으로 열어요', c)
    m0 = P(page, "__potato.state.project.media.length"); P(page, "id => { __potato.image.openMedias([id]); }", mid); page.wait_for_selector('.dlg >> text=너무 큰 그림이에요'); page.click('.dlg-foot >> text=줄여서 열기')
    page.wait_for_function("n => __potato.state.project.canvases.length > n", arg=n0 + 1, timeout=60000)
    ok(P(page, "__potato.state.project.media.length") == m0, '32: 전에 줄여 둔 그림이 있으면 또 만들지 않고 그것으로 열어요')
    P(page, "id => { __potato.image.openMedias([id]); }", mid); page.wait_for_selector('.dlg >> text=너무 큰 그림이에요'); page.click('.dlg-foot >> text=그대로 열기 (보기만)')
    page.wait_for_function("__potato.state.project.canvases.some(c => c.w === 66000)", timeout=60000); page.wait_for_timeout(500)
    clear_toasts(page); e0 = len(errlog(page))
    P(page, "__potato.run('tool.brush')"); P(page, "__potato.run('view.fit')"); page.wait_for_timeout(300)
    vp = page.locator('.viewport').bounding_box(); x, y = vp['x'] + vp['width'] / 2, vp['y'] + vp['height'] / 2
    page.mouse.move(x, y); page.mouse.down()
    for i in range(10): page.mouse.move(x + i * 6, y + i * 2)
    page.mouse.up(); page.wait_for_timeout(1500)
    P(page, "__potato.run('tool.fill')"); page.mouse.click(x, y); page.wait_for_timeout(800)
    tt = [t for t in toasts(page) if '너무 커서' in t]; al = errlog(page); new = al[:len(al) - e0]   # 기록은 새것이 앞이에요
    ok(len(tt) == 1 and '그릴 수 없어요' in tt[0], '32: 너무 큰 그림판에 붓·채우기를 대면 알림 하나로 알려요', toasts(page))
    ok(not page.errs and not any(m.startswith('알 수 없는 오류') for m in new), '32: 잡히지 않은 화면 오류가 생기지 않아요 (기록에도 알 수 없는 오류 없음)', page.errs, new)
    # 45: 여러 크기·형식으로 내보내기도 막힌 것만 빼고
    P(page, "(() => { const p = __potato.state.project; p.canvases = p.canvases.filter(c => c.name === '가'); p.activeCanvas = p.canvases[0].id; __potato.store.commit('시험: 정리'); })()")
    open_new(page, '긴그림.png', TALL)
    P(page, "__potato.settings.set('exportSet', { png: false, jpg: false, webp: true, sizes: '100, 50', q: 90, scope: 'all' })")
    clear_toasts(page); n0 = len(downs); P(page, "__potato.run('file.exportSet')"); page.wait_for_selector('.dlg >> text=여러 크기·형식으로 내보내기')
    with page.expect_download(timeout=90000) as dl: page.click('.dlg-foot >> text=내보내기')
    names = sorted(zipfile.ZipFile(dl.value.path()).namelist()); wait_toast(page, '너무 길어서', 30000)
    ok(names == ['가 150x100.webp', '가 300x200.webp', '긴그림 32x8500.webp'], '45: 긴 그림의 원래 크기 WebP만 빼고 나머지는 ZIP에 담아요', names)
    tt = [t for t in toasts(page) if '너무 길어서' in t]; ok(tt and "'긴그림'" in tt[0], '45: 막힌 것은 이름과 까닭을 알려요', toasts(page))
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


with sync_playwright() as pw:
    want = sys.argv[1:] or ['s1', 's2', 's3', 's4']
    for n in want: globals()[n](pw)
if FAIL:
    print('b18_g1b: 틀린 것', len(FAIL), FAIL); sys.exit(1)
print('b18_g1b: 모두 통과')
