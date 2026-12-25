# 그림판 저장 시험: 고친 그림판 표시(●·저장 안 한 그림판 N), Ctrl+S는 고친 것만 저장할 곳에 바로(같은 이름은 덮어쓰기, 원래 그림을 처음 덮을 때만 물어요), 번호 붙여 새로,
# NAI 정보 남기기(저장의 기본, 검수 2번)·지우기, 형식·크기·뒤에 붙일 말, 저장하면 표시가 사라지고 다시 켜도 이어져요, 고칠 때마다 바로 저장,
# 자동 흰칠 검토 묻기, 허락을 못 받았을 때, 다른 작업실의 Ctrl+S, 저장 안 한 그림판 지우기·작업 바꾸기 알림, 폴더를 못 고르는 브라우저(내려받기)  (python3 -I tests/save.py)
import base64, gzip, json, os, struct, sys, tempfile, zlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))


def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


# NAI가 만든 것 같은 PNG: 글자 칸(tEXt)과 투명도 끝 비트(stealth)에 같은 설정을 담아요
def nai_png(w, h, prompt, rgb=(90, 120, 200)):
    px = [[list(rgb) + [255] for x in range(w)] for y in range(h)]
    info = {'Description': prompt, 'Software': 'NovelAI', 'Source': 'NovelAI Diffusion V4.5 4BDE2A90', 'Comment': json.dumps({'prompt': prompt, 'seed': 4321, 'steps': 28})}
    pay = gzip.compress(json.dumps(info).encode()); bits = ''.join('%08d' % int(bin(b)[2:]) for b in b'stealth_pngcomp') + '%032d' % int(bin(len(pay) * 8)[2:]) + ''.join('%08d' % int(bin(b)[2:]) for b in pay)
    for i, b in enumerate(bits): x, y = divmod(i, h); px[y][x][3] = 254 | int(b)
    rows = b''.join(b'\x00' + bytes(sum(r, [])) for r in px)
    txt = b''.join(chunk(b'tEXt', k.encode() + b'\x00' + v.encode('utf-8')) for k, v in info.items())
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + txt + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


def texts(data):   # PNG 글자 칸 이름들
    out, p = [], 8
    while p + 12 <= len(data):
        n = struct.unpack('>I', data[p:p + 4])[0]; t = data[p + 4:p + 8]
        if t in (b'tEXt', b'iTXt', b'zTXt'): out.append(data[p + 8:p + 8 + n].split(b'\x00')[0].decode())
        if t == b'IEND': break
        p += 12 + n
    return out


D = tempfile.mkdtemp(); GA, NA, DA = os.path.join(D, '가.png'), os.path.join(D, '나.png'), os.path.join(D, '다.png')
open(GA, 'wb').write(nai_png(160, 120, '1girl, secret save'))
open(NA, 'wb').write(png_bytes(140, 100, lambda x, y: (200, 60 + x // 2, 40, 255)))
open(DA, 'wb').write(png_bytes(120, 90, lambda x, y: (30, 160, 90, 255)))
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
# 메모리 속 가짜 폴더 (showDirectoryPicker): FS = 경로 → 파일 내용, PERM = 지금 허락, DENY = 허락을 물으면 거절
FAKE = """(() => { window.FS = {}; window.DIRS = {}; window.PICKS = 0; window.ASKED = 0; window.PERM = 'granted'; window.DENY = false;
  const dir = path => ({ kind: 'directory', name: path.split('/').pop(),
    async getDirectoryHandle(n, o) { const p = path + '/' + n; if (!DIRS[p]) { if (!(o && o.create)) throw new DOMException('없어요', 'NotFoundError'); DIRS[p] = 1; } return dir(p); },
    async getFileHandle(n, o) { const p = path + '/' + n; if (DIRS[p]) throw new DOMException('폴더예요', 'TypeMismatchError');
      if (!(p in FS)) { if (!(o && o.create)) throw new DOMException('없어요', 'NotFoundError'); FS[p] = null; }
      return { kind: 'file', name: n, async createWritable() { const parts = []; return { async write(b) { parts.push(b); }, async close() { FS[p] = new Uint8Array(await new Blob(parts).arrayBuffer()); } }; } }; },
    async queryPermission() { return PERM; }, async requestPermission() { ASKED++; if (DENY) return 'denied'; PERM = 'granted'; return 'granted'; } });
  window.showDirectoryPicker = async () => { PICKS++; return dir('내 그림'); }; })()"""
files = lambda page: sorted(P(page, "Object.keys(FS).filter(k => FS[k])"))
def read(page, path):
    return base64.b64decode(P(page, "(p => { const u = FS[p] || new Uint8Array(); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); })('%s')" % path))
STEALTH = "(async p => __potato.files.hasStealth(new Blob([FS[p]])))"
SIZE = "(async p => { const b = await createImageBitmap(new Blob([FS[p]])); return [b.width, b.height]; })"
CV = lambda n: "__potato.state.project.canvases.find(c => c.name === '%s')" % n
def edit(page, n, k=5):   # 그 그림판의 첫 레이어 밝기를 바꿔요 (투명도는 그대로라 숨은 정보 자리도 그대로)
    P(page, "(() => { const l = %s.layers[0]; l.adj = { ...(l.adj || {}), bright: ((l.adj || {}).bright || 0) + %d }; __potato.store.commit('시험: 밝기'); })()" % (CV(n), k)); page.wait_for_timeout(80)
dots = lambda page: P(page, "[...document.querySelectorAll('.doc-tab')].filter(t => t.querySelector('.doc-tab-dirty')).map(t => t.querySelector('.doc-tab-name').lastChild.textContent)")
chip = lambda page: P(page, "(document.querySelector('.doc-unsaved') || {}).textContent || ''")
toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent)")
def wait_toast(page, text, ms=10000):
    page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)
def clear_toasts(page): P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
def key(page, k): page.locator('.viewport').focus(); page.keyboard.press(k)
def cfg(page, **o):   # 그림 저장 설정 창에서 고르고 '확인'
    P(page, "__potato.run('file.saveCfg')"); page.wait_for_selector('.dlg >> text=그림 저장 설정')
    for label, v in o.items():
        el = page.locator('.dlg [aria-label="%s"]' % label)
        if isinstance(v, bool): el.set_checked(v)
        elif el.evaluate('e => e.tagName') == 'SELECT': el.select_option(str(v))
        else: el.fill(v)
    page.click('.dlg-foot >> text=확인'); page.wait_for_timeout(100)

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    ctx = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True); page = ctx.new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("__potato.image && __potato.files && __potato.store")
    P(page, FAKE)
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files([GA, NA, DA]); page.wait_for_function("__potato.state.project.canvases.length === 3 && __potato.state.bitmaps.size === 3"); page.wait_for_timeout(400)

    # 1) 막 연 그림판은 고친 게 아니에요. Ctrl+S는 저장할 것이 없다고 알려요 (폴더도 묻지 않아요)
    assert dots(page) == [] and chip(page) == '', (dots(page), chip(page))
    assert P(page, "__potato.image.save.changedList().length") == 0
    key(page, 'Control+s'); wait_toast(page, '고친 그림판이 없어요'); assert P(page, "PICKS") == 0 and page.locator('.dlg').count() == 0
    # 이름만 바꾼 것도 고친 게 아니에요
    P(page, "(() => { %s.name = '가'; __potato.store.commit('이름'); })()" % CV('가')); assert dots(page) == []

    # 2) 고치면 탭에 ●, 탭 줄에 '저장 안 한 그림판 1'
    edit(page, '가'); assert dots(page) == ['가'] and '저장 안 한 그림판 1' in chip(page), (dots(page), chip(page))
    assert [t.inner_text() for t in page.locator('.doc-tab-name').all()] == ['가', '나', '다']   # 탭 이름 글은 그대로
    shot(page, 's01-dirty')
    # 3) 처음 Ctrl+S: 저장 설정 창 → '저장하기'에서 폴더를 고르고 바로 저장. 고친 '가'만, NAI 정보는 처음엔 남겨요 (원래 파일 자리에 덮어쓸 수 있어서)
    clear_toasts(page); key(page, 'Control+s'); page.wait_for_selector('.dlg >> text=그림 저장 설정'); shot(page, 's02-cfg')
    assert page.locator('.dlg .save-where').inner_text() == '아직 고르지 않았어요'
    page.click('.dlg-foot >> text=저장하기'); wait_toast(page, "'내 그림'에 저장했어요")
    assert files(page) == ['내 그림/가.png'], files(page)
    assert any("그림 1장('가.png')을 '내 그림'에 저장했어요. NAI 정보는 남겼어요." in t for t in toasts(page)), toasts(page)
    g1 = read(page, '내 그림/가.png'); assert g1[:8] == b'\x89PNG\r\n\x1a\n' and 'Comment' in texts(g1) and P(page, STEALTH + "('내 그림/가.png')") is True, texts(g1)
    assert dots(page) == [] and chip(page) == '' and P(page, "PICKS") == 1 and P(page, "__potato.state.project.saveTo.name") == '내 그림'

    # 4) 둘을 고치고 Ctrl+S: 고친 것만, 같은 이름은 덮어써요 (번호가 붙지 않아요). 앱이 저장해 둔 파일이라 묻지 않고 바로 (원래 그림을 처음 덮을 때만 물어요: b18_g1·b18_g1b)
    edit(page, '가'); edit(page, '나'); assert dots(page) == ['가', '나'] and '2' in chip(page)
    clear_toasts(page); key(page, 'Control+s'); wait_toast(page, "그림 2장을 '내 그림'에 저장했어요")
    assert files(page) == ['내 그림/가.png', '내 그림/나.png'], files(page)
    assert read(page, '내 그림/가.png') != g1 and dots(page) == [] and P(page, "PICKS") == 1 and page.locator('.dlg').count() == 0
    # 지금 그림판만 (Alt+S), 열린 그림판 모두 (Ctrl+Alt+S)
    P(page, "__potato.image.showCanvas(%s.id)" % CV('다')); page.wait_for_timeout(100)
    clear_toasts(page); key(page, 'Alt+s'); wait_toast(page, "그림 1장('다.png')"); assert files(page) == ['내 그림/가.png', '내 그림/나.png', '내 그림/다.png']
    edit(page, '가'); clear_toasts(page); key(page, 'Alt+s'); wait_toast(page, "그림 1장('다.png')"); assert dots(page) == ['가']   # 다른 그림판의 ●는 그대로

    # 5) 저장하면 표시가 사라지고 다시 켜도 이어져요 (저장 안 한 '가'만 ●)
    P(page, "__potato.store.saveNow()"); page.reload(); page.wait_for_function("window.__potato && __potato.image && __potato.store && __potato.state.project.canvases.length === 3"); page.wait_for_timeout(500)
    assert dots(page) == ['가'] and '저장 안 한 그림판 1' in chip(page), (dots(page), chip(page))
    # 다시 켜면 브라우저 폴더 허락은 다시 받아요 (가짜 폴더는 메모리에만 있어서 다시 골라요)
    P(page, FAKE); clear_toasts(page); key(page, 'Control+s'); wait_toast(page, "'내 그림'에 저장했어요")
    assert P(page, "PICKS") == 1 and files(page) == ['내 그림/가.png'] and dots(page) == []

    # 6) 번호 붙여 새로: 같은 이름이 있으면 (2)
    cfg(page, **{'같은 이름': 'num'}); edit(page, '가'); clear_toasts(page); key(page, 'Control+s'); wait_toast(page, '번호를 붙였어요')
    assert files(page) == ['내 그림/가(2).png', '내 그림/가.png'], files(page)
    assert any("그림 1장('가(2).png')" in t for t in toasts(page)), toasts(page)

    # 7) NAI 정보 남기기: 글자 칸과 숨은 정보까지 그대로 (그림을 옮기지 않았을 때)
    cfg(page, **{'같은 이름': 'over', 'NAI 정보': 'keep'}); edit(page, '가'); clear_toasts(page); key(page, 'Control+s'); wait_toast(page, 'NAI 정보는 남겼어요')
    g2 = read(page, '내 그림/가.png'); assert 'Comment' in texts(g2) and 'Description' in texts(g2) and P(page, STEALTH + "('내 그림/가.png')") is True, texts(g2)

    # 8) 형식·크기·뒤에 붙일 말: JPG, 절반, '_고침'으로 열린 그림판 모두
    cfg(page, **{'형식': 'jpg', '크기': '0.5', '뒤에 붙일 말': '_고침', 'NAI 정보': 'strip'}); clear_toasts(page); key(page, 'Control+Alt+s'); wait_toast(page, "그림 3장을 '내 그림'에 저장했어요")
    new = [f for f in files(page) if '_고침' in f]; assert new == ['내 그림/가_고침.jpg', '내 그림/나_고침.jpg', '내 그림/다_고침.jpg'], files(page)
    assert read(page, new[0])[:3] == b'\xff\xd8\xff' and P(page, SIZE + "('%s')" % new[0]) == [80, 60] and P(page, SIZE + "('%s')" % new[1]) == [70, 50]
    cfg(page, **{'형식': 'same', '크기': '1', '뒤에 붙일 말': ''})
    # 보관함 폴더 모양대로 하위 폴더
    P(page, "(() => { const S = __potato.store, f = S.ensureFolder('1화'); __potato.state.project.media.filter(m => m.name === '나.png').forEach(m => { m.folder = f; }); S.commit('폴더로'); })()")
    cfg(page, **{'보관함 폴더 모양대로 하위 폴더 만들기': True}); edit(page, '나'); clear_toasts(page); key(page, 'Control+s'); wait_toast(page, "그림 1장('나.png')")
    assert '내 그림/1화/나.png' in files(page), files(page)
    cfg(page, **{'보관함 폴더 모양대로 하위 폴더 만들기': False})
    # 명령 찾기(Ctrl+K)의 말로도 찾아요
    key(page, 'Control+k'); page.fill('.pal-input', '덮어쓰기'); page.wait_for_timeout(80)
    assert '고친 그림판 모두 저장' in page.locator('.pal-list').inner_text(); page.keyboard.press('Escape'); page.wait_for_timeout(100)

    # 9) 자동 흰칠 검토: 확인하지 않은 그림판이면 저장할 때도 물어요 (취소하면 저장하지 않아요)
    P(page, "(() => { %s.czr = { hit: true, ok: false }; __potato.store.commit('검토 표시'); })()" % CV('가')); edit(page, '가'); before = read(page, '내 그림/가.png')
    key(page, 'Control+s'); page.wait_for_selector('.dlg >> text=확인하지 않은 그림판이 있어요'); assert page.locator('.dlg-foot >> text=그래도 저장하기').count() == 1
    page.click('.dlg-foot >> text=취소'); page.wait_for_timeout(200); assert read(page, '내 그림/가.png') == before and dots(page) == ['가'], (dots(page), files(page), toasts(page))

    # 10) 고칠 때마다 바로 저장: 손을 멈추고 잠시 뒤 고친 그림판을 저장해요. 검토하지 않은 그림판은 기다려요
    P(page, "__potato.image.save.AUTO.ms = 300"); cfg(page, **{'고칠 때마다 바로 저장 (손을 멈추고 2초 뒤)': True})
    nb = read(page, '내 그림/나.png'); edit(page, '나'); page.wait_for_function("!document.querySelector('.doc-tab .doc-tab-dirty') || [...document.querySelectorAll('.doc-tab')].every(t => !t.querySelector('.doc-tab-dirty') || t.textContent.includes('가'))", timeout=8000)
    page.wait_for_timeout(300); assert read(page, '내 그림/나.png') != nb and dots(page) == ['가'], dots(page)
    page.wait_for_timeout(900); assert dots(page) == ['가'] and read(page, '내 그림/가.png') == before   # 검토 안 한 '가'는 그대로
    key(page, 'Control+s'); page.click('.dlg-foot >> text=그래도 저장하기')   # '가.png'는 앱이 저장해 둔 파일이라 NAI 정보를 지워 덮어도 묻지 않아요 (원래 그림일 때만 물어요)
    page.wait_for_function("document.querySelectorAll('.doc-tab-dirty').length === 0", timeout=8000)
    assert read(page, '내 그림/가.png') != before
    cfg(page, **{'고칠 때마다 바로 저장 (손을 멈추고 2초 뒤)': False}); P(page, "(() => { delete %s.czr; __potato.store.commit('검토 끝'); })()" % CV('가'))

    # 11) 허락을 못 받으면 까닭과 '다른 폴더 고르기'를 알려요. 고르면 그 폴더에 저장해요
    P(page, "PERM = 'prompt'; DENY = true"); edit(page, '다'); clear_toasts(page); key(page, 'Control+s'); wait_toast(page, '쓸 허락을 받지 못했어요')
    assert P(page, "ASKED") >= 1 and dots(page) == ['다'] and page.locator('.toast .toast-act >> text=다른 폴더 고르기').count() == 1
    P(page, "DENY = false"); page.click('.toast .toast-act >> text=다른 폴더 고르기'); wait_toast(page, "그림 1장('다.png')"); assert dots(page) == []

    # 12) 탭 줄의 '저장 안 한 그림판' 단추를 눌러도 저장해요
    # (방금 '다른 폴더 고르기'로 새로 고른 폴더라 앱이 써 둔 파일인지 몰라요: 같은 이름은 처음 한 번 물어요. 가짜 폴더는 같은 폴더인지 견주지 못해요)
    edit(page, '나'); edit(page, '다'); clear_toasts(page); page.click('.doc-unsaved'); page.wait_for_selector('.dlg >> text=원래 파일을 덮어쓸까요?'); page.click('.dlg-foot >> text=덮어쓰기'); wait_toast(page, "그림 2장을 '내 그림'에 저장했어요"); assert chip(page) == ''

    # 13) 메뉴: 이미지 작업실의 Ctrl+S는 그림 저장이라 '지금 저장'(작업)에는 키를 적지 않아요. 다른 작업실의 Ctrl+S는 작업 저장 그대로
    page.click('.mb-item >> text=파일'); menu = page.locator('.menu').inner_text(); page.keyboard.press('Escape')
    assert '고친 그림판 모두 저장' in menu and '그림 저장 설정' in menu and '지금 그림판 바로 내보내기' in menu, menu
    page.click('.mb-item >> text=파일'); keys = P(page, "Object.fromEntries([...document.querySelectorAll('.menu .menu-item')].map(e => [e.querySelector('.menu-label').textContent, e.querySelector('.menu-keys').textContent]))"); page.keyboard.press('Escape')
    assert keys.get('고친 그림판 모두 저장') == 'Ctrl + S' and keys.get('작업 저장 (앱 안에만)') == '', keys
    edit(page, '나'); page.keyboard.press('Alt+2'); page.wait_for_timeout(300); clear_toasts(page); page.keyboard.press('Control+s'); wait_toast(page, '작업을 앱 안에 저장했어요. 평소에도 고칠 때마다')
    page.keyboard.press('Alt+1'); page.wait_for_timeout(300); assert dots(page) == ['나']
    # 탭 우클릭 메뉴에도 저장이 있어요
    page.click('.doc-tab:has-text("나") .doc-tab-name', button='right'); m = page.locator('.menu').inner_text(); page.keyboard.press('Escape')
    assert '지금 그림판 저장' in m and '고친 그림판 모두 저장' in m and '그림 저장 설정' in m, m

    # 14) 저장 안 한 그림판을 지울 때는 한 번 알려요 (지우기 창 안에서)
    page.click('.doc-tab:has-text("나") .icon-btn'); page.wait_for_selector('.dlg >> text=아직 파일로 저장하지 않았어요'); page.click('.dlg-foot >> text=취소')
    # 다른 작업으로 바꾸면 두고 온 작업에 저장 안 한 그림판이 있다고 한 번 알려요
    name = P(page, "__potato.state.project.name"); clear_toasts(page); P(page, "__potato.store.newProject('저장 시험 둘')"); wait_toast(page, "'%s' 작업에 저장 안 한 그림판이 1개 있어요" % name)
    assert not errs, errs
    ctx.close()

    # 15) 폴더를 고를 수 없는 브라우저: 처음 한 번 설정을 묻고 내려받기로 저장해요
    ctx = br.new_context(viewport={'width': 1280, 'height': 800}, accept_downloads=True); page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("__potato.image && __potato.files"); P(page, "window.showDirectoryPicker = undefined")
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files([GA]); page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1"); page.wait_for_timeout(300)
    edit(page, '가'); key(page, 'Control+s'); page.wait_for_selector('.dlg >> text=그림 저장 설정')
    assert page.locator('.dlg .save-where').inner_text() == '내려받기' and page.locator('.dlg [aria-label="고칠 때마다 바로 저장 (손을 멈추고 2초 뒤)"]').is_disabled()
    with page.expect_download() as dl: page.click('.dlg-foot >> text=저장하기')
    p = dl.value.path(); data = open(p, 'rb').read(); assert dl.value.suggested_filename == '가.png' and 'Comment' in texts(data), dl.value.suggested_filename
    wait_toast(page, '내려받기로 저장했어요'); assert dots(page) == []
    edit(page, '가')
    with page.expect_download() as dl: key(page, 'Control+s')   # 두 번째부터는 묻지 않아요
    assert dl.value.suggested_filename == '가.png' and page.locator('.dlg').count() == 0
    assert not errs, errs
    ctx.close(); br.close()
print('save ok')
