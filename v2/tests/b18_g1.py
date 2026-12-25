# 베타 17 검수 고침 시험 (이미지 저장·내보내기·용량 맞추기 묶음)  (python3 -I tests/b18_g1.py)
# 2) 저장이 원래 파일·NAI 정보를 묻지 않고 덮지 않아요: 처음 값은 NAI 정보 남기기, 같은 이름을 처음 덮어쓸 때·NAI 정보가 지워지거나 크기가 줄어드는 덮어쓰기는 물어요, 바로 저장은 묻지 않고 기다려요
# 18) PSD도 'NAI 정보 지우기'를 따라 숨은 프롬프트를 지워요   32) 너무 큰 그림은 열기 전에 줄여서 열지 물어요
# 38) 용량 맞추기가 필요보다 많이 줄이지 않아요   39) WebP가 되어 프롬프트가 빠지면 '남겼어요'라고 하지 않아요   41) ZIP 속 '..' 폴더 이름은 버려요
# 44) 용량 맞추기 한 장도 진행 알림, 겹쳐 누르면 두 번 만들지 않아요   45) 여러 장 중 하나가 막혀도 나머지는 나와요   58) 작업 저장과 그림 파일 저장 이름
# 59) HTML판 내보내기는 다운로드 폴더라고 알려요   66) 용량 맞추기는 지난번 값부터 (다시 찾지 않게)   69) 창의 첫 초점·메뉴에서 연 창을 닫은 뒤 초점
# 88) 저장 실패 까닭 글을 자르지 않아요   89) 'PNG가 넘을 때'   95) 열 수 없는 파일 알림   98) 크기 글 하나로   106) 탭 ×는 '그림판 닫기'
import base64, gzip, io, json, os, struct, sys, tempfile, zipfile, zlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))


def ok(c, what, *more):   # 하나가 틀려도 끝까지 보고 마지막에 한꺼번에 알려요
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:700] for m in more]), flush=True)
    if not c: FAIL.append(what)


def png_raw(w, h, rows, text=None):
    txt = b''.join(chunk(b'tEXt', k.encode() + b'\x00' + v.encode('utf-8')) for k, v in (text or {}).items())
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + txt + chunk(b'IDAT', zlib.compress(rows, 1)) + chunk(b'IEND', b'')


def solid(w, h, rgba):
    return png_raw(w, h, (b'\x00' + bytes(rgba) * w) * h)


def noise(w, h, text=None, seed=1):   # 잘 줄지 않는 그림 (알파는 모두 255)
    import random
    r = random.Random(seed); rows = bytearray()
    for y in range(h):
        line = bytearray(r.getrandbits(8) for _ in range(w * 3)) if w * h < 400000 else bytearray(os.urandom(w * 3))
        rows += b'\x00' + b''.join(bytes(line[i:i + 3]) + b'\xff' for i in range(0, w * 3, 3))
    return png_raw(w, h, bytes(rows), text)


# NAI가 만든 것 같은 PNG: 글자 칸(tEXt)과 투명도 끝 비트(stealth)에 같은 설정을 담아요 (save.py와 같은 모양)
def nai_png(w, h, prompt, rgb=(90, 120, 200)):
    px = [[list(rgb) + [255] for x in range(w)] for y in range(h)]
    info = {'Description': prompt, 'Software': 'NovelAI', 'Source': 'NovelAI Diffusion V4.5 4BDE2A90', 'Comment': json.dumps({'prompt': prompt, 'seed': 4321, 'steps': 28})}
    pay = gzip.compress(json.dumps(info).encode()); bits = ''.join('%08d' % int(bin(b)[2:]) for b in b'stealth_pngcomp') + '%032d' % int(bin(len(pay) * 8)[2:]) + ''.join('%08d' % int(bin(b)[2:]) for b in pay)
    for i, b in enumerate(bits): x, y = divmod(i, h); px[y][x][3] = 254 | int(b)
    rows = b''.join(b'\x00' + bytes(sum(r, [])) for r in px)
    return png_raw(w, h, rows, info)


def texts(data):
    out, p = [], 8
    while p + 12 <= len(data):
        n = struct.unpack('>I', data[p:p + 4])[0]; t = data[p + 4:p + 8]
        if t in (b'tEXt', b'iTXt', b'zTXt'): out.append(data[p + 8:p + 8 + n].split(b'\x00')[0].decode())
        if t == b'IEND': break
        p += 12 + n
    return out


D = tempfile.mkdtemp()
def put(name, data):
    p = os.path.join(D, name); open(p, 'wb').write(data); return p
NAI = nai_png(160, 120, '1girl, secret save')
GA, NA = put('가.png', NAI), put('나.png', solid(140, 100, (200, 60, 40, 255)))
NZ_DATA = noise(900, 900, seed=7); NZ = put('잡음.png', NZ_DATA)
NOISE_META = put('잡음글.png', noise(420, 420, {'Comment': 'SECRETPROMPT', 'Software': 'NovelAI'}))
TALL = put('긴그림.png', noise(64, 17000, seed=3))
FAKE_PNG = put('가짜그림.png', b'\x89PNG\r\n\x1a\nnope')
WIDE = put('넓은그림.png', solid(66000, 8, (10, 200, 90, 255)))
ZIPF = os.path.join(D, 'dots.zip')
with zipfile.ZipFile(ZIPF, 'w') as z:
    z.writestr(zipfile.ZipInfo('../../../evil.png'), solid(8, 8, (1, 2, 3, 255)))
    z.writestr(zipfile.ZipInfo('ok/../../up.png'), solid(8, 8, (4, 5, 6, 255)))

# 메모리 속 가짜 폴더 (showDirectoryPicker): FS = 경로 → 파일 내용 (save.py와 같아요)
FAKE = """(() => { window.FS = {}; window.DIRS = {}; window.PICKS = 0; window.PERM = 'granted';
  const dir = path => ({ kind: 'directory', name: path.split('/').pop(),
    async getDirectoryHandle(n, o) { const p = path + '/' + n; if (!DIRS[p]) { if (!(o && o.create)) throw new DOMException('없어요', 'NotFoundError'); DIRS[p] = 1; } return dir(p); },
    async getFileHandle(n, o) { const p = path + '/' + n; if (DIRS[p]) throw new DOMException('폴더예요', 'TypeMismatchError');
      if (!(p in FS)) { if (!(o && o.create)) throw new DOMException('없어요', 'NotFoundError'); FS[p] = null; }
      return { kind: 'file', name: n, async getFile() { return new File([FS[p] || new Uint8Array()], n); }, async createWritable() { const parts = []; return { async write(b) { parts.push(b); }, async close() { FS[p] = new Uint8Array(await new Blob(parts).arrayBuffer()); } }; } }; },
    async queryPermission() { return PERM; }, async requestPermission() { return 'granted'; } });
  window.showDirectoryPicker = async () => { PICKS++; return dir('내 그림'); }; })()"""
files = lambda page: sorted(P(page, "Object.keys(FS).filter(k => FS[k])"))
def read(page, path):
    return base64.b64decode(P(page, "(p => { const u = FS[p] || new Uint8Array(); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); })('%s')" % path))
def write_fs(page, path, data):
    P(page, "([p, b]) => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); FS[p] = u; }", [path, base64.b64encode(data).decode()])
STEALTH = "(async p => __potato.files.hasStealth(new Blob([FS[p]])))"
SIZE = "(async p => { const b = await createImageBitmap(new Blob([FS[p]])); return [b.width, b.height]; })"
CV = lambda n: "__potato.state.project.canvases.find(c => c.name === '%s')" % n
def edit(page, n, k=5):   # 첫 레이어 밝기만 바꿔요 (투명도는 그대로)
    P(page, "(() => { const l = %s.layers[0]; l.adj = { ...(l.adj || {}), bright: ((l.adj || {}).bright || 0) + %d }; __potato.store.commit('시험: 밝기'); })()" % (CV(n), k)); page.wait_for_timeout(80)
dots = lambda page: P(page, "[...document.querySelectorAll('.doc-tab')].filter(t => t.querySelector('.doc-tab-dirty')).map(t => t.querySelector('.doc-tab-name').lastChild.textContent)")
chip = lambda page: P(page, "(document.querySelector('.doc-unsaved') || {}).title || ''")
toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent)")
def wait_toast(page, text, ms=20000):
    page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)
def clear_toasts(page): P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
def key(page, k): page.locator('.viewport').focus(); page.keyboard.press(k)
def cfg(page, **o):   # 그림 저장 설정 창에서 고르고 '확인'
    P(page, "__potato.run('file.saveCfg')"); page.wait_for_selector('.dlg >> text=그림 저장 설정')
    for label, v in o.items():
        el = page.locator('.dlg [aria-label="%s"]' % label)
        if isinstance(v, bool): el.set_checked(v)
        elif el.evaluate('e => e.tagName') == 'SELECT': el.select_option(str(v))
        else: el.fill(v); el.dispatch_event('change')
    page.click('.dlg-foot >> text=확인'); page.wait_for_timeout(100)
def errlog(page): return P(page, "(() => { const k = Object.keys(localStorage).find(k => k.endsWith('.errlog')); return k ? JSON.parse(localStorage.getItem(k)).map(r => r.msg) : []; })()")


def start(pw, dl=False):
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=dl); page = ctx.new_page(); page.set_default_timeout(30000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.files && __potato.fit")
    return br, page


def open_files(page, paths):
    n0 = P(page, "__potato.state.project.canvases.length")
    with page.expect_file_chooser() as fc: P(page, "__potato.run('file.open')") if P(page, "__potato.state.project.canvases.length") else page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(paths); page.wait_for_function("n => __potato.state.project.canvases.length >= n", arg=n0 + len(paths), timeout=60000); page.wait_for_timeout(300)


# ===== 1) 저장: 원래 파일·NAI 정보 (2·88·45·44·69) =====
def s1(pw):
    print('1) 저장 (폴더에 바로)')
    br, page = start(pw); P(page, FAKE)
    write_fs(page, '내 그림/가.png', NAI); write_fs(page, '내 그림/잡음.png', NZ_DATA)   # 처음 그림을 연 폴더 = 저장할 곳 (원래 파일이 있어요)
    open_files(page, [GA, NA, NZ])
    edit(page, '가'); clear_toasts(page); key(page, 'Control+s'); page.wait_for_selector('.dlg >> text=그림 저장 설정')
    ok(page.input_value('.dlg select[aria-label="NAI 정보"]') == 'keep' and page.input_value('.dlg select[aria-label="같은 이름"]') == 'over', '처음 저장 창: NAI 정보는 남기기, 같은 이름은 덮어쓰기')
    fa = P(page, "(() => { const a = document.activeElement; return [!!a.closest('.dlg'), a.getAttribute('aria-label')]; })()")
    ok(fa[0] and fa[1] == '뒤에 붙일 말', '69: 용량 맞추기가 꺼져 있어도 첫 초점은 창 안의 입력 칸', fa)
    page.click('.dlg-foot >> text=저장하기'); page.wait_for_selector('.dlg >> text=원래 파일을 덮어쓸까요?')
    t = page.inner_text('.dlg'); ok("'가.png'" in t and '되돌릴 수 없어요' in t and 'NAI 정보' not in t, '같은 이름의 원래 파일이 있으면 처음 한 번 물어요 (NAI 정보는 남기니 그 말은 없어요)', t)
    ok(P(page, "document.activeElement.textContent") == '번호 붙여 새로', 'Enter로는 안전한 쪽(번호 붙여 새로)이 눌려요', P(page, "document.activeElement.textContent"))
    page.click('.dlg-foot >> text=번호 붙여 새로'); wait_toast(page, '번호를 붙였어요')
    ok(files(page) == ['내 그림/가(2).png', '내 그림/가.png', '내 그림/잡음.png'] and read(page, '내 그림/가.png') == NAI, "번호 붙여 새로: 원래 파일은 그대로, '가(2).png'로", files(page))
    ok('Comment' in texts(read(page, '내 그림/가(2).png')), '새 파일에도 NAI 정보가 남아요')
    # 다시 고치고 저장: '번호 붙여 새로'를 고른 그림판은 묻지 않고 그 '가(2).png'에 다시 써요 (저장할 때마다 (3)·(4)… 사본이 늘지 않게, 끝까지 써 보기 검증)
    edit(page, '가'); clear_toasts(page); key(page, 'Control+s'); wait_toast(page, "그림 1장('가(2).png')")
    ok(page.locator('.dlg').count() == 0 and files(page) == ['내 그림/가(2).png', '내 그림/가.png', '내 그림/잡음.png'] and read(page, '내 그림/가.png') == NAI, "번호 붙여 새로 뒤: 다음 저장은 묻지 않고 '가(2).png'에 (사본이 늘지 않아요)", files(page))
    # 그 사본을 지우면 처음처럼 같은 이름을 보고 또 물어요 → 덮어쓰기
    P(page, "delete FS['내 그림/가(2).png']")
    edit(page, '가'); clear_toasts(page); key(page, 'Control+s'); page.wait_for_selector('.dlg >> text=원래 파일을 덮어쓸까요?'); page.click('.dlg-foot >> text=덮어쓰기'); wait_toast(page, "그림 1장('가.png')")
    g = read(page, '내 그림/가.png'); ok(g != NAI and 'Comment' in texts(g) and P(page, STEALTH + "('내 그림/가.png')") is True, '덮어써도 NAI 정보(글자 칸·숨은 정보)는 남아요', texts(g))
    ok(P(page, "__potato.settings.get('imgSave').overOk") == ['over'], '같은 이름 덮어쓰기는 한 번 답하면 기억해요', P(page, "__potato.settings.get('imgSave')"))
    edit(page, '가'); clear_toasts(page); key(page, 'Control+s'); wait_toast(page, "그림 1장('가.png')"); ok(page.locator('.dlg').count() == 0, '그다음부터는 묻지 않고 바로 덮어써요')
    # NAI 정보 지우기로 바꾸면: 앱이 써 둔 파일은 묻지 않고 덮지만, 원래 그림(처음 연 NAI 그림)을 덮으면 프롬프트가 사라지니 또 물어요. 취소하면 그대로
    cfg(page, **{'NAI 정보': 'strip'}); ok(P(page, "__potato.settings.get('imgSave').overOk") == ['over'], '설정 창을 닫아도 답한 것은 그대로')
    write_fs(page, '내 그림/가.png', NAI)   # 원래 그림을 다시 그 자리에 놓아요 (다른 프로그램으로 되돌려 놓은 것처럼)
    before = read(page, '내 그림/가.png'); edit(page, '가'); clear_toasts(page); key(page, 'Control+s'); page.wait_for_selector('.dlg >> text=원래 파일을 덮어쓸까요?')
    ok('NAI 정보(프롬프트·설정)가 지워져요' in page.inner_text('.dlg') and page.locator('.dlg [aria-label="다음부터 이런 덮어쓰기는 묻지 않기"]').count() == 1, 'NAI 정보가 지워지는 덮어쓰기는 다시 물어요 (다음부터 묻지 않기 칸)')
    page.click('.dlg-foot >> text=취소'); page.wait_for_timeout(300)
    ok(read(page, '내 그림/가.png') == before and dots(page) == ['가'], '취소하면 원래 파일은 그대로, ●도 그대로', dots(page))
    # 용량 맞추기(크기 줄이기)까지 켜면: 크기가 줄어드는 것도 알려요. 이번엔 '다음부터 묻지 않기'
    cfg(page, **{'용량 맞추기': True, '용량 (MB 이하)': '0.3'})   # '잡음'(900×900, 약 3MB)은 크기를 줄여서 PNG 그대로 (처음 값)
    P(page, "__potato.image.showCanvas(%s.id)" % CV('잡음')); page.wait_for_timeout(100)
    clear_toasts(page); key(page, 'Alt+s'); page.wait_for_selector('.dlg >> text=원래 파일을 덮어쓸까요?', timeout=60000)
    t = page.inner_text('.dlg'); ok('크기를 줄인 그림' in t and 'NAI 정보(프롬프트' not in t, '용량 맞추기로 크기가 줄면 그 자리에 줄인 그림이 들어간다고 알려요', t)
    page.check('.dlg [aria-label="다음부터 이런 덮어쓰기는 묻지 않기"]'); page.click('.dlg-foot >> text=덮어쓰기'); wait_toast(page, "그림 1장('잡음.png')", 60000)
    ok(sorted(P(page, "__potato.settings.get('imgSave').overOk")) == ['over', 'small'] and P(page, SIZE + "('내 그림/잡음.png')")[0] < 900, "'다음부터 묻지 않기'를 고르면 그 덮어쓰기는 기억해요", P(page, "__potato.settings.get('imgSave').overOk"))
    # 44: 용량 맞추기를 켠 한 장 저장도 진행 알림이 떠요. 도는 동안 또 누르면 두 번 만들지 않아요 (용량을 바꿔서 처음부터 찾게)
    cfg(page, **{'용량 (MB 이하)': '0.25'})
    P(page, "(() => { window.__busy = []; new MutationObserver(() => document.querySelectorAll('.toast.busy').forEach(t => __busy.push(t.textContent))).observe(document.body, { childList: true, subtree: true }); })()")
    edit(page, '잡음'); clear_toasts(page); key(page, 'Alt+s'); page.wait_for_timeout(30); key(page, 'Alt+s'); wait_toast(page, "그림 1장('잡음.png')", 60000)
    ok(any('용량에 맞춰 저장하는 중' in b for b in P(page, "__busy")), '44: 한 장이어도 용량 맞추기는 진행 알림', P(page, "__busy"))
    ok(any('그림을 저장하는 중이에요. 다 되면' in t for t in toasts(page)), '44: 저장하는 동안 또 누르면 기다려 달라고 해요', toasts(page))
    # 바로 저장은 물어야 하는 덮어쓰기를 하지 않고 기다려요 (NAI 정보가 지워지는 '가')
    P(page, "__potato.image.save.AUTO.ms = 200"); cfg(page, **{'용량 맞추기': False, '고칠 때마다 바로 저장 (손을 멈추고 2초 뒤)': True})
    before = read(page, '내 그림/가.png'); edit(page, '가'); page.wait_for_function("(document.querySelector('.doc-unsaved') || {}).title?.includes('덮어쓰기 확인을 기다려요')", timeout=15000)
    ok(read(page, '내 그림/가.png') == before and dots(page) == ['가'], '바로 저장은 NAI 정보가 지워지는 덮어쓰기를 묻지 않고 하지 않아요 (표시로 알려요)', chip(page))
    cfg(page, **{'고칠 때마다 바로 저장 (손을 멈추고 2초 뒤)': False, 'NAI 정보': 'keep'})
    # 45·88: 여러 장 중 하나가 막혀도 나머지는 저장하고, 까닭 글은 자르지 않아요
    P(page, "(async () => { const f = new File([await (await fetch('data:image/png;base64,%s')).blob()], '긴그림.png', { type: 'image/png' }); await __potato.image.importFiles([f], { asNew: true }); })()" % base64.b64encode(open(TALL, 'rb').read()).decode())
    page.wait_for_function("__potato.state.project.canvases.some(c => c.name === '긴그림')", timeout=60000)
    P(page, "(() => { const o = __potato.settings.get('imgSave'); __potato.settings.set('imgSave', { ...o, cap: { on: true, mb: 0.3, png: 'webp' } }); })()")
    edit(page, '가'); edit(page, '긴그림'); clear_toasts(page); key(page, 'Control+s')
    wait_toast(page, "그림 1장('가.png')", 60000); wait_toast(page, '너무 길어서')
    tt = [t for t in toasts(page) if '너무 길어서' in t]
    ok(tt and tt[0].endswith('골라 주세요.') and "'PNG가 넘을 때'" in tt[0] and "'긴그림' 그림은" in tt[0], "88: 까닭 글을 끝까지 ('PNG가 넘을 때' 칸 이름도 화면과 같게)", tt)
    ok('내 그림/가.png' in files(page) and not any('긴그림' in f for f in files(page)) and dots(page) == ['긴그림'], '45: 막힌 그림판만 빼고 나머지는 저장해요', files(page), dots(page))
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


# ===== 2) 내보내기·PSD·열기 (HTML판 내려받기) =====
def s2(pw):
    print('2) 내보내기·PSD·열기')
    br, page = start(pw, dl=True); P(page, "window.showDirectoryPicker = undefined")
    downs = []; page.on('download', lambda d: downs.append(d))
    open_files(page, [GA, NOISE_META])
    # 59: 내보낸 곳을 알려요
    P(page, "__potato.image.showCanvas(%s.id)" % CV('가')); clear_toasts(page)
    with page.expect_download(): key(page, 'Control+e')
    wait_toast(page, '내보냈어요'); t = [x for x in toasts(page) if '내보냈어요' in x][0]
    ok('다운로드 폴더' in t and 'Ctrl+J' in t, '59: HTML판은 브라우저의 다운로드 폴더라고 알려요', t)
    # 39: 남기기 + 용량 맞추기로 WebP가 되면 프롬프트가 빠졌다고 알려요
    P(page, "__potato.image.showCanvas(%s.id)" % CV('잡음글')); key(page, 'Control+Alt+e'); page.wait_for_selector('.dlg >> text=그림판 내보내기')
    fa = P(page, "!!document.activeElement.closest('.dlg')"); ok(fa, '69: 내보내기 창도 첫 초점이 창 안이에요', P(page, "document.activeElement.outerHTML.slice(0, 80)"))
    page.select_option('.dlg select[aria-label="NAI 정보"]', 'keep'); page.check('.dlg [aria-label="용량 맞추기"]'); page.fill('.dlg [aria-label="용량 (MB 이하)"]', '0.2'); page.locator('.dlg [aria-label="용량 (MB 이하)"]').dispatch_event('change')
    ok(page.locator('.dlg .field-name >> text=PNG가 넘을 때').is_visible(), "89: 칸 이름이 화면에도 'PNG가 넘을 때'")
    page.select_option('.dlg select[aria-label="PNG가 넘을 때"]', 'webp'); clear_toasts(page)
    with page.expect_download() as dl: page.click('.dlg-foot >> text=내보내기')
    data = open(dl.value.path(), 'rb').read(); wait_toast(page, '내보냈어요'); t = [x for x in toasts(page) if '내보냈어요' in x][0]
    ok(dl.value.suggested_filename == '잡음글.webp' and b'SECRETPROMPT' not in data, 'WebP로 바뀌었고 글 프롬프트는 없어요', dl.value.suggested_filename)
    ok('남겼어요' not in t and 'WebP로 바뀐 그림이라 NAI 정보(프롬프트)는 남지 않았어요' in t, "39: '남겼어요' 대신 프롬프트가 남지 않았다고 알려요", t)
    # 66: 같은 그림판을 같은 설정으로 다시 맞추면 지난번 값부터 해 봐서 한 번에 끝나요
    P(page, "(() => { window.__tb = 0; const o = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (...a) { if (this.width > 200) window.__tb++; return o.apply(this, a); }; })()")
    with page.expect_download() as dl: key(page, 'Control+e')
    n2 = P(page, "__tb"); ok(n2 == 1, '66: 다시 내보낼 때는 지난번에 맞춘 값으로 한 번만 만들어요', n2)
    # 44: 용량 맞추기 한 장 내보내기는 진행 알림, 겹쳐 누르면 한 번만
    P(page, "__potato.settings.set('imgExport', { ...__potato.settings.get('imgExport'), cap: { on: true, mb: 0.15, png: 'webp' } })")
    P(page, "(() => { window.__busy = []; new MutationObserver(() => document.querySelectorAll('.toast.busy').forEach(t => __busy.push(t.textContent))).observe(document.body, { childList: true, subtree: true }); })()")
    n0 = len(downs); clear_toasts(page); key(page, 'Control+e'); page.wait_for_timeout(20); key(page, 'Control+e'); wait_toast(page, '내보냈어요', 60000); page.wait_for_timeout(800)
    ok(len(downs) - n0 == 1 and any('내보내는 중이에요. 다 되면' in t for t in toasts(page)), '44: 내보내는 동안 또 누르면 두 번 만들지 않고 기다려 달라고 해요', len(downs) - n0, toasts(page))
    ok(any('용량에 맞추는 중' in b for b in P(page, "__busy")), '44: 한 장이어도 용량 맞추기는 진행 알림', P(page, "__busy"))
    # 45: 여러 장 중 하나가 막혀도 나머지는 내보내요
    P(page, "(async () => { const f = new File([await (await fetch('data:image/png;base64,%s')).blob()], '긴그림.png', { type: 'image/png' }); await __potato.image.importFiles([f], { asNew: true }); })()" % base64.b64encode(open(TALL, 'rb').read()).decode())
    page.wait_for_function("__potato.state.project.canvases.some(c => c.name === '긴그림')", timeout=60000)
    P(page, "__potato.settings.set('imgExport', { scope: 'all', fmt: 'webp', q: 90, k: 1, cap: { on: false, mb: 5, png: 'shrink' } })")
    n0 = len(downs); clear_toasts(page); P(page, "__potato.run('file.exportDlg', 'all')"); page.wait_for_selector('.dlg >> text=그림판 내보내기'); page.click('.dlg-foot >> text=내보내기')
    wait_toast(page, '너무 길어서', 60000); wait_toast(page, '그림 2장을', 60000); page.wait_for_timeout(500)
    ok(len(downs) - n0 == 1 and downs[-1].suggested_filename.endswith('그림판.zip'), '45: 긴 그림만 빼고 나머지 그림판은 내보내요 (ZIP 하나)', [d.suggested_filename for d in downs[n0:]], toasts(page))
    ok(any('그림 2장을' in t and '다운로드 폴더' in t for t in toasts(page)), '45: 나머지 두 장이 나왔다고 알려요', toasts(page))
    # 18: PSD도 NAI 정보 지우기를 따라요 (레이어와 합친 그림 모두)
    P(page, "__potato.image.showCanvas(%s.id)" % CV('가'))
    r = P(page, """async () => { const I = __potato.image, c = __potato.state.project.canvases.find(c => c.name === '가'), out = {};
      for (const strip of [true, false]) { const { blob, n } = await I.psd.psdOf(c, null, strip); const n0 = __potato.state.project.media.length;
        await I.importFiles([new File([blob], 'psd시험.psd')], { lib: true }); const flat = __potato.state.project.media.slice(n0).find(m => !m.hidden);
        await I.importFiles([new File([blob], 'psd시험2.psd')], { asNew: true }); const cv = __potato.state.project.canvases.at(-1), lm = cv.layers.map(l => l.mediaId);
        const st = async id => __potato.files.hasStealth(await __potato.store.mediaBlob(id));
        out[strip ? 'strip' : 'keep'] = { n, flat: flat ? await st(flat.id) : null, layers: await Promise.all(lm.map(st)) }; }
      return out; }""")
    ok(r['strip']['flat'] is False and r['strip']['layers'] == [False] and r['strip']['n'] > 0, '18: 지우기면 PSD의 합친 그림·레이어 모두 숨은 프롬프트가 없어요', r)
    ok(r['keep']['layers'] == [True], '남기기면 레이어에 그대로 남아요', r)
    P(page, "__potato.image.showCanvas(%s.id)" % CV('가')); P(page, "__potato.settings.set('meta', 'strip')"); key(page, 'Control+Alt+e'); page.wait_for_selector('.dlg >> text=그림판 내보내기')
    page.select_option('.dlg select[aria-label="범위"]', 'cur'); page.select_option('.dlg select[aria-label="NAI 정보"]', 'strip'); clear_toasts(page)
    with page.expect_download() as dl: page.click('.dlg >> text=레이어째 PSD로 내보내기')
    wait_toast(page, '.psd'); t = [x for x in toasts(page) if '.psd' in x][0]; ok('NAI 정보는 지웠어요' in t and '다운로드 폴더' in t, '18: 내보내기 창의 PSD 단추가 NAI 정보 칸을 따르고 알려요', t)
    # 95: 열 수 없는 파일
    clear_toasts(page); P(page, "(async () => { await __potato.image.importFiles([new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])], '가짜그림.png', { type: 'image/png' })], { asNew: true }); })()")
    wait_toast(page, '가짜그림.png'); t = [x for x in toasts(page) if '가짜그림' in x][0]
    ok("'가짜그림.png' 파일은 그림 파일이 아니거나 망가져서 열 수 없어요. 다른 파일을 골라 주세요." == t, '95: 무엇이 문제인지와 할 일을 알려요 (조사도 맞게)', t)
    # 32: 너무 큰 그림은 열기 전에 물어요 → 줄여서 열기
    n0 = P(page, "__potato.state.project.canvases.length")
    with page.expect_file_chooser() as fc: P(page, "__potato.run('file.open')")
    fc.value.set_files([WIDE]); page.wait_for_selector('.dlg >> text=너무 큰 그림이에요', timeout=60000)
    t = page.inner_text('.dlg'); ok('66000 × 8' in t and '줄여서 열까요?' in t and '32767 × 4' in t, '32: 크기와 줄인 크기를 알려 주고 줄여서 열지 물어요', t)
    page.click('.dlg-foot >> text=줄여서 열기'); page.wait_for_function("n => __potato.state.project.canvases.length > n", arg=n0, timeout=60000)
    c = P(page, "(() => { const c = __potato.state.project.canvases.at(-1); return [c.name, c.w, c.h, __potato.state.project.media.some(m => m.name === '넓은그림.png' && m.w === 66000)]; })()")
    ok(c == ['넓은그림 (줄임)', 32767, 4, True], '32: 줄인 그림으로 열고, 원래 그림은 보관함에 그대로', c)
    ok(P(page, "[__potato.fit.tooBig(20000, 20000), __potato.fit.tooBig(12000, 12000), __potato.fit.tooBig(800, 40000), __potato.fit.tooBig(70000, 10)]") == [True, False, False, True], '32: 너무 큰지 가르는 셈 (넓이·한 변)')
    # 106·58: 이름
    ok(P(page, "[...document.querySelectorAll('.doc-tab .icon-btn')].every(b => b.title === '그림판 닫기' && / 닫기$/.test(b.getAttribute('aria-label')))"), "106: 탭 ×는 '그림판 닫기'")
    ok(P(page, "__potato.cmds().find(c => c.id === 'file.save').title") == '작업 저장 (앱 안에만)' and page.inner_text('.st-save').startswith('작업 저장'), "58: 앱 안 작업 저장은 '작업 저장 (앱 안에만)', 상태 줄도 '작업 저장됨'", page.inner_text('.st-save'))
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


# ===== 3) 셈: 용량 맞추기·크기 글·ZIP 속 '..'·메뉴 초점 (38·66·98·41·69) =====
def s3(pw):
    print('3) 셈과 초점')
    br, page = start(pw)
    r = P(page, """async () => { const F = __potato.fit, out = {};
      const mk = (w, hh) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d'), id = g.createImageData(w, hh); let s = 99;
        for (let i = 0; i < id.data.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; id.data[i] = s & 255; id.data[i + 1] = (s >> 8) & 255; id.data[i + 2] = (s >> 16) & 255; id.data[i + 3] = 255; } g.putImageData(id, 0, 0); return c; };
      const C = mk(1200, 1200), enc = async (t, q, k) => { const d = document.createElement('canvas'); d.width = Math.max(1, Math.round(1200 * k)); d.height = Math.max(1, Math.round(1200 * k)); d.getContext('2d').drawImage(C, 0, 0, d.width, d.height); return new Promise(res => d.toBlob(res, t, q / 100)); };
      for (const [t, mb] of [['image/jpeg', 0.1], ['image/webp', 0.15]]) { const max = mb * 1e6, a = await F.fitEncode(enc, t, 92, { max, w: 1200, h: 1200 });
        const b = await F.fitEncode(enc, t, 92, { max, w: 1200, h: 1200, hint: { type: a.type, q: a.q, k: a.k } });
        out[t] = { fit: a.fit, ratio: a.blob.size / max, k: a.k, q: a.q, tries: a.tries, hintTries: b.tries, hintSame: b.k === a.k && b.q === a.q }; }
      out.txt = [F.mbText(5e6), F.mbText(5e6 - 1), F.mbText(25000), F.mbText(500), F.mbText(2.4e9)];
      return out; }""")
    for t in ['image/jpeg', 'image/webp']:
        x = r[t]; ok(x['fit'] and x['ratio'] >= 0.85 and x['k'] < 1 and x['tries'] <= 17, '38: %s 크기를 줄여야 할 때도 목표의 85%% 넘게 (덜 줄여요)' % t, x)
        ok(x['hintTries'] == 1 and x['hintSame'], '66: 지난번 값(hint)이 맞으면 한 번만 만들어요 (%s)' % t, x)
    ok(r['txt'] == ['5.00MB', '5.00MB', '25KB', '500B', '2.4GB'], '98: 크기 글은 하나로 (1MB = 1,000,000바이트, 붙여 써요)', r['txt'])
    # 41: ZIP 속 '..' 폴더 이름은 버려요. 저장할 때도 한 번 더 걸러요
    z = base64.b64encode(open(ZIPF, 'rb').read()).decode()
    d = P(page, """async b => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
      const items = await __potato.files.expandItems([{ file: new File([u], 'dots.zip', { type: 'application/zip' }), dir: '' }]); return items.map(i => i.dir + '|' + i.file.name); }""", z)
    ok(sorted(d) == ['dots/ok|up.png', 'dots|evil.png'], "41: ZIP 속 '..'은 폴더 이름으로 남지 않아요", d)
    P(page, FAKE)
    w = P(page, """async () => { const d = await showDirectoryPicker(), F = __potato.files; const a = await F.writeInto({ handle: d }, 'a/../../b.png', new Blob(['x'])), b = await F.writeInto({ handle: d }, '../c.png', new Blob(['y'])); return [a, b, Object.keys(FS).sort()]; }""")
    ok(w[0] == 'a/b.png' and w[1] == 'c.png' and w[2] == ['내 그림/a/b.png', '내 그림/c.png'], "41: 저장할 때도 '..'을 걸러서 고른 폴더 안에만 써요", w)
    # 69: 메뉴에서 연 창을 닫으면 초점이 그 메뉴 이름 단추로 돌아가요
    open_files(page, [NA])
    page.locator('.mb-item >> text=파일').focus(); page.keyboard.press('Enter'); page.wait_for_selector('.menu')
    for _ in range(60):
        if 'menu-item' in P(page, "document.activeElement.className") and P(page, "document.activeElement.textContent").startswith('그림 저장 설정'): break
        page.keyboard.press('ArrowDown')
    page.keyboard.press('Enter'); page.wait_for_selector('.dlg >> text=그림 저장 설정')
    ok(P(page, "!!document.activeElement.closest('.dlg')"), '69: 메뉴에서 열어도 첫 초점은 창 안')
    page.keyboard.press('Escape'); page.wait_for_timeout(150)
    f = P(page, "[document.activeElement.className, document.activeElement.textContent]")
    ok('mb-item' in f[0] and f[1] == '파일', "69: 창을 닫으면 '파일' 메뉴 단추로 초점이 돌아가요", f)
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


# ===== 4) 일괄 처리의 용량 맞추기도 숨은 정보는 한 번만 지우고, 다 된 그림에는 남지 않아요 (66) =====
def s4(pw):
    print('4) 일괄 처리 용량 맞추기와 숨은 정보')
    br, page = start(pw); page.wait_for_function("__potato.batch && __potato.picked")
    n0 = P(page, "__potato.state.project.media.length")
    P(page, "(async b => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); await __potato.image.importFiles([new File([u], '가.png', { type: 'image/png' })], { lib: true }); })", base64.b64encode(NAI).decode())
    page.wait_for_function("n => __potato.state.project.media.length > n", arg=n0); mid = P(page, "__potato.state.project.media.at(-1).id")
    ok(P(page, "async id => __potato.files.hasStealth(await __potato.store.mediaBlob(id))", mid) is True, '넣은 그림에는 숨은 정보가 있어요')
    for fmt in ['image/webp', 'image/png']:
        P(page, "id => { __potato.picked.clear(); __potato.picked.add(id); }", mid)
        P(page, "p => __potato.settings.set('batch', { ...(__potato.settings.get('batch') || {}), ...p })", {'from': 'picked', 'out': 'bin', 'fmt': fmt, 'q': 92, 'meta': 'strip', 'cap': {'on': True, 'mb': 0.05, 'png': 'shrink'}, 'adj': {'on': False}, 'wm': {'on': False}})
        m0 = P(page, "__potato.state.project.media.length"); P(page, "__potato.run('batch.run')")
        page.wait_for_function("n => __potato.state.project.media.length > n", arg=m0, timeout=60000); page.wait_for_timeout(300)
        out = P(page, "async n => { const m = __potato.state.project.media.slice(n).find(x => !x.hidden); const b = await __potato.store.mediaBlob(m.id); return [b.type, await __potato.files.hasStealth(b), await __potato.files.hasMeta(b)]; }", m0)
        ok(out[0] == fmt and out[1] is False and out[2] is False, '일괄 처리 + 용량 맞추기(%s): 다 된 그림에 NAI 정보가 없어요' % fmt, out)
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


with sync_playwright() as pw:
    want = sys.argv[1:] or ['s1', 's2', 's3', 's4']
    for n in want: globals()[n](pw)
if FAIL:
    print('b18_g1: 틀린 것', len(FAIL), FAIL); sys.exit(1)
print('b18_g1: 모두 통과')
