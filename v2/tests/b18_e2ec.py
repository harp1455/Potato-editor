"""베타 17 검수 고침 뒤 '처음부터 끝까지 써 보기'에서 찾은 것 (python3 -I tests/b18_e2ec.py)
A. 고른 곳 모자이크·흐리게·색 채우기, 얹은 그림(스티커), 가림막으로 가린 그림판도 '그림판에서 고친 그림'이에요: 일괄 처리는 고친 대로, 컷에 놓을 때는 물어요
B. 덮어쓰기 물음에서 '번호 붙여 새로'를 고른 그림판은 다음 저장도 그 (2) 파일에 (사본이 늘지 않아요). 바로 저장이 멈추면 한 번 알려요
C. 같은 그림 알림은 그림판을 가리지 않아요 (단추 말고는 누름이 밑으로, 그림판을 누르면 사라져요).
   '보관함 것 쓰기'는 같은 이름의 탭을 만들지 않고, 고치지 않은 그림판에 ●를 붙이지 않아요. 명령 찾기에서 '글씨'·'글자 크기'로 설정을 찾아요
D. MV 꾸미기 창 글은 해요체"""
import base64
import importlib.util
import re
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
PAGE = 'file://' + str(HERE.parent.parent / 'dist' / 'v2' / 'index.html')
spec = importlib.util.spec_from_file_location('samples', HERE / 'samples.py'); samples = importlib.util.module_from_spec(spec); spec.loader.exec_module(samples)
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []
B64 = lambda b: base64.b64encode(b).decode()
MEDIA = "__potato.state.project.media.filter(m => !m.hidden)"
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"


def ok(c, what, *more):
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:600] for m in more]), flush=True)
    if not c: FAIL.append(what)


def start(pw, vp=(1440, 900)):
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': vp[0], 'height': vp[1]}, device_scale_factor=1); page = ctx.new_page(); page.set_default_timeout(30000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e)[:300])); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.batch && __potato.cut && __potato.sel && __potato.fit && __potato.picked")
    P(page, "__potato.settings.set('room', 'image')")
    # 뜬 알림을 모두 적어 둬요 (금방 사라지는 것도)
    P(page, "(() => { window.__T = []; const seen = new WeakSet(); new MutationObserver(() => document.querySelectorAll('.toast').forEach(t => { if (!seen.has(t) && t.textContent) { seen.add(t); __T.push(t.textContent); } })).observe(document.body, { childList: true, subtree: true }); })()")
    return br, page


toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')")
clear_toasts = lambda page: P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
seen = lambda page: P(page, "window.__T")
def wait_toast(page, text, ms=30000): page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)
def key(page, k): page.locator('.viewport').focus(); page.keyboard.press(k)
dots = lambda page: P(page, "[...document.querySelectorAll('.doc-tab')].filter(t => t.querySelector('.doc-tab-dirty')).map(t => t.querySelector('.doc-tab-name').lastChild.textContent)")
tabs = lambda page: P(page, "[...document.querySelectorAll('.doc-tab .doc-tab-name')].map(t => t.lastChild.textContent)")
# 그림 파일(바이트)을 이름을 붙여 열어요 (o = { asNew } 또는 { lib })
OPEN = """async ([n, b, o]) => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  const before = __potato.state.project.media.length; await __potato.image.importFiles([new File([u], n, { type: 'image/png' })], o);
  const m = __potato.state.project.media.slice(before).find(m => !m.hidden); return m ? m.id : null; }"""
def open_bytes(page, name, data, o=None): return P(page, OPEN, [name, B64(data), o or {'asNew': True}])
# 색 네모 그림 만들기: [이름, 폭, 높이, 색] → PNG 바이트 (페이지 안에서)
MAKE = """async ([w, hh, col, col2]) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, w, hh);
  if (col2) { g.fillStyle = col2; for (let y = 0; y < hh; y += 10) for (let x = (y / 10) % 2 * 10; x < w; x += 20) g.fillRect(x, y, 10, 10); }
  const b = await new Promise(r => c.toBlob(r, 'image/png')), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }"""
def make(page, w, hh, col, col2=None): return base64.b64decode(P(page, MAKE, [w, hh, col, col2]))
# 보관함 그림 한 점의 색: [id, x, y]
PIX = """async ([id, x, y]) => { const b = await __potato.store.mediaBlob(id), bmp = await createImageBitmap(b), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0); return [...g.getImageData(x, y, 1, 1).data]; }"""
# 두 보관함 그림의 고른 곳(50,40 ~ 150,110) 안에서 색이 다른 화소 수
DIFF = """async ([a, b]) => { const px = async id => { const bmp = await createImageBitmap(await __potato.store.mediaBlob(id)), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0); return g.getImageData(50, 40, 100, 70).data; };
  const A = await px(a), B = await px(b); let n = 0; for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) + Math.abs(A[i+1] - B[i+1]) + Math.abs(A[i+2] - B[i+2]) > 30) n++; return n; }"""
# 그림판 합친 그림의 분홍 화소 수
PINK = """async id => { const c = __potato.state.project.canvases.find(c => c.id === id); const f = await __potato.image.flatten(c); const d = f.getContext('2d').getImageData(0, 0, f.width, f.height).data; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i+1] < 90 && d[i+2] > 80 && d[i+3] > 0) n++; return n; }"""
SETB = "p => __potato.settings.set('batch', { ...(__potato.settings.get('batch') || {}), ...p })"

# 메모리 속 가짜 폴더 (b18_g1b.py와 같아요): FS = 경로 → 내용, WN = 경로 → 쓴 횟수
FAKE = """() => { window.FS = {}; window.DIRS = {}; window.WN = {};
  const dir = path => ({ kind: 'directory', name: path.split('/').pop(), __p: path, async isSameEntry(o) { return !!o && o.__p === path; },
    async getDirectoryHandle(n, o) { const p = path + '/' + n; if (!DIRS[p]) { if (!(o && o.create)) throw new DOMException('없어요', 'NotFoundError'); DIRS[p] = 1; } return dir(p); },
    async getFileHandle(n, o) { const p = path + '/' + n; if (DIRS[p]) throw new DOMException('폴더예요', 'TypeMismatchError');
      if (!(p in FS)) { if (!(o && o.create)) throw new DOMException('없어요', 'NotFoundError'); FS[p] = null; }
      return { kind: 'file', name: n, async getFile() { return new File([FS[p] || new Uint8Array()], n); },
        async createWritable() { const parts = []; return { async write(b) { parts.push(b); }, async close() { FS[p] = new Uint8Array(await new Blob(parts).arrayBuffer()); WN[p] = (WN[p] || 0) + 1; } }; } }; },
    async queryPermission() { return 'granted'; }, async requestPermission() { return 'granted'; } });
  window.showDirectoryPicker = async () => dir('내 그림'); }"""
files = lambda page: sorted(P(page, "Object.keys(FS).filter(k => FS[k])"))
def write_fs(page, path, data): P(page, "([p, b]) => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); FS[p] = u; }", [path, B64(data)])
def read_fs(page, path): return base64.b64decode(P(page, "(p => { const u = FS[p] || new Uint8Array(); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); })('%s')" % path))
def pick_target(page):   # 그림 저장 설정 창에서 폴더를 고르고 '확인'
    P(page, "__potato.run('file.saveCfg')"); page.wait_for_selector('.dlg >> text=그림 저장 설정')
    page.locator('.dlg .save-where').locator('xpath=following-sibling::button[1]').click(); page.wait_for_function("!!__potato.state.project.saveTo"); page.wait_for_timeout(200); page.click('.dlg-foot >> text=확인'); page.wait_for_timeout(150)
def nudge(page):   # 지금 그림판의 첫 레이어 밝기만 조금 (고친 것)
    P(page, "(() => { const c = %s, l = c.layers[0]; l.adj = { ...(l.adj || {}), bright: ((l.adj || {}).bright || 0) + 2 }; __potato.store.commit('시험: 밝기'); })()" % AC); page.wait_for_timeout(80)


# ===== A. 여러 가지로 가린 그림판도 따라가요 =====
WAYS = ['mosaic', 'blur', 'fill', 'sticker', 'mask']
def sA(pw):
    print('A. 모자이크·흐리게·색 채우기·얹은 그림·가림막으로 가린 그림판 (검수 1번 덜 된 곳)')
    br, page = start(pw)
    ids = {}
    for i, w in enumerate(WAYS):   # 분홍 바탕에 파란 바둑판 (한 장마다 색을 조금 달리해서 같은 그림 알림이 뜨지 않게)
        ids[w] = open_bytes(page, w + '.png', make(page, 200, 150, 'rgb(255,0,%d)' % (128 + i), 'rgb(30,60,%d)' % (200 + i)))
    page.wait_for_function("n => __potato.state.project.canvases.length >= n", arg=len(WAYS)); page.wait_for_timeout(400)
    wid = open_bytes(page, '흰 스티커.png', make(page, 60, 60, '#ffffff'), {'lib': True})
    for w in WAYS:
        P(page, "n => __potato.image.showCanvas(__potato.state.project.canvases.find(c => c.name === n).id)", w); page.wait_for_timeout(150)
        if w == 'sticker':
            P(page, "id => __potato.image.placeMedias([id])", wid); page.wait_for_timeout(600)
            P(page, "(() => { const c = %s, l = c.layers.at(-1); l.x = 70; l.y = 45; l.scale = 1; __potato.store.commit('시험: 스티커 옮기기'); })()" % AC)
        else:
            P(page, "(() => { const c = %s; __potato.state.project.sel = c.layers[0].id; __potato.sel.selFor(c); __potato.sel.selRect('new', 50, 40, 100, 70); __potato.emit(); })()" % AC); page.wait_for_timeout(100)
            if w == 'fill':
                P(page, "__potato.run('sel.fill')"); page.wait_for_selector('.dlg >> text=고른 곳 색 채우기'); page.click('.dlg-foot >> text=채우기')
            elif w == 'mask': P(page, "__potato.run('layer.maskHide')")
            else: P(page, "c => __potato.run(c)", 'sel.' + w)
            page.wait_for_timeout(700); P(page, "__potato.sel.selNone()")
        page.wait_for_timeout(200)
    lay = P(page, "ws => ws.map(w => { const c = __potato.state.project.canvases.find(c => c.name === w); return [w, c.layers.length, !!c.layers[0].maskId]; })", WAYS)
    ok(all(n == 2 for _, n, _m in lay[:4]) and lay[4][2], '가린 레이어(또는 가림막)가 생겼어요', lay)
    page.wait_for_timeout(300)
    tag = P(page, "ids => ids.map(id => !!document.querySelector(`.bin-panel .media[data-id=\"${id}\"] .media-tag.edited`))", [ids[w] for w in WAYS])
    ok(all(tag), "다섯 가지 모두 보관함 썸네일에 '그림판에서 고침'이 붙어요", dict(zip(WAYS, tag)))
    # 일괄 처리 (처음 값: 그림판에서 고친 대로)
    P(page, "__potato.settings.set('room', 'batch')"); page.wait_for_timeout(500)
    P(page, "ids => { __potato.picked.clear(); ids.forEach(i => __potato.picked.add(i)); __potato.emit(); }", [ids[w] for w in WAYS])
    P(page, SETB, {'from': 'picked', 'out': 'bin'}); m0 = P(page, "__potato.state.project.media.length"); clear_toasts(page)
    P(page, "__potato.run('batch.run')")
    page.wait_for_function("() => [...document.querySelectorAll('.toast')].some(e => /넣었어요|하지 못했어요|처리하지 못했어요/.test(e.textContent))", timeout=90000); page.wait_for_timeout(200)
    t = toasts(page); ok('그림판에서 고친 5장은 고친 대로' in t, '일괄 처리 알림: 다섯 장 모두 그림판에서 고친 대로 했어요', t)
    out = dict((n.rsplit('.', 1)[0], i) for i, n in P(page, "n => __potato.state.project.media.slice(n).filter(m => !m.hidden).map(m => [m.id, m.name])", m0))
    px = {w: P(page, PIX, [out.get(w), 100, 75]) if out.get(w) else None for w in WAYS}
    ok(px['fill'] and min(px['fill'][:3]) >= 248, '색 채우기(흰색)로 가린 곳이 결과에서도 흰색이에요', px['fill'])
    ok(px['sticker'] and min(px['sticker'][:3]) >= 248, '얹은 흰 그림이 결과에도 있어요', px['sticker'])
    ok(px['mask'] and px['mask'][3] == 0, '가림막으로 가린 곳은 결과에서도 비어 있어요', px['mask'])
    diff = {w: P(page, DIFF, [ids[w], out.get(w)]) if out.get(w) else None for w in ('mosaic', 'blur')}
    ok(all(diff[w] and diff[w] > 1000 for w in diff), '모자이크·흐리게 한 곳은 결과에서도 원본과 달라요 (고른 곳 안에서 바뀐 화소 수)', diff)
    # 컷에 놓기: 묻고, 처음 단추는 '그림판에서 고친 대로'
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(400); P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(300)
    for w in ('mosaic', 'sticker', 'mask'):
        P(page, "id => { window.__pl = __potato.cut.placeInCut([id]); }", ids[w]); page.wait_for_timeout(600)
        asked = page.locator('.dlg >> text=그림판에서 고친 그림이 있어요').count() > 0
        ok(asked, f"컷에 놓을 때 '{w}' 그림판도 물어요", asked)
        if asked: page.keyboard.press('Escape'); page.wait_for_timeout(200)
        P(page, "window.__pl")
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


# ===== B. 번호 붙여 새로 고른 그림판은 그 파일에 · 바로 저장이 멈추면 알려요 =====
def sB(pw):
    print("B. '번호 붙여 새로' 뒤의 저장과 바로 저장 알림")
    br, page = start(pw); P(page, FAKE); P(page, "__potato.image.save.AUTO.ms = 200")
    ORIG = make(page, 160, 120, 'rgb(90,120,200)', 'rgb(200,200,40)')
    write_fs(page, '내 그림/가.png', ORIG); open_bytes(page, '가.png', ORIG); page.wait_for_timeout(300)
    P(page, "__potato.settings.set('imgSave', { fmt: 'same', q: 92, k: 1, meta: 'keep', suffix: '', clash: 'over', dirs: false, auto: true })"); pick_target(page)
    nudge(page); page.wait_for_function("(document.querySelector('.doc-unsaved') || {}).title?.includes('덮어쓰기 확인을 기다려요')", timeout=15000); page.wait_for_timeout(300)
    stop = [t for t in seen(page) if '바로 저장을 멈췄어요' in t]
    ok(len(stop) == 1 and "'가.png'" in stop[0] and '지금 저장' in stop[0], '바로 저장이 덮어쓰기 확인을 기다리면 알림으로 한 번 알려요', stop)
    nudge(page); page.wait_for_timeout(1200)
    ok(len([t for t in seen(page) if '바로 저장을 멈췄어요' in t]) == 1 and read_fs(page, '내 그림/가.png') == ORIG, '더 고쳐도 다시 알리지 않고, 원래 파일은 그대로예요')
    page.click('.toast >> text=지금 저장'); page.wait_for_selector('.dlg >> text=원래 파일을 덮어쓸까요?')
    page.keyboard.press('Enter'); wait_toast(page, "그림 1장('가(2).png')")   # Enter = 번호 붙여 새로
    ok(files(page) == ['내 그림/가(2).png', '내 그림/가.png'] and read_fs(page, '내 그림/가.png') == ORIG, "번호 붙여 새로: 원래 파일은 그대로, '가(2).png'로", files(page))
    # 바로 저장이 다시 돌고, 그 (2) 파일에 다시 써요
    n0 = P(page, "WN['내 그림/가(2).png'] || 0")
    for i in range(2):
        nudge(page)
        try: page.wait_for_function("n => (WN['내 그림/가(2).png'] || 0) >= n && !document.querySelector('.doc-unsaved')", arg=n0 + i + 1, timeout=15000)
        except Exception: pass
    ok(P(page, "WN['내 그림/가(2).png']") == n0 + 2 and files(page) == ['내 그림/가(2).png', '내 그림/가.png'] and page.locator('.dlg').count() == 0, "바로 저장도 묻지 않고 '가(2).png'에 다시 써요 ((3)·(4)가 생기지 않아요)", P(page, "WN"), files(page))
    # 손으로 Ctrl+S 해도 같아요 (끝까지 써 보기에서 Enter를 네 번 하면 (2)~(5)가 생기던 것)
    P(page, "__potato.settings.set('imgSave', { ...__potato.settings.get('imgSave'), auto: false })")
    for i in range(3):
        nudge(page); clear_toasts(page); key(page, 'Control+s'); page.wait_for_timeout(200)
        if page.locator('.dlg').count(): page.keyboard.press('Enter')
        wait_toast(page, "그림 1장('가(2).png')")
    ok(files(page) == ['내 그림/가(2).png', '내 그림/가.png'] and read_fs(page, '내 그림/가.png') == ORIG and page.locator('.dlg').count() == 0, 'Ctrl+S를 거듭해도 묻지 않고 사본이 늘지 않아요', files(page))
    ok(P(page, "Object.values(__potato.state.project.saveTo.as || {}).map(v => v[1])") == ['가(2).png'], '그림판마다 쓴 파일은 작업에 남아요 (다시 켜도 이어져요)', P(page, "__potato.state.project.saveTo"))
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


# ===== C. 같은 그림 알림 · 보관함 것 쓰기 · 명령 찾기 =====
def sC(pw):
    print('C. 같은 그림 알림이 그림판을 가리지 않아요 (1280×720) · 보관함 것 쓰기 · 명령 찾기')
    br, page = start(pw, (1280, 720)); P(page, FAKE)
    A1 = CP = samples.char_png()   # 같은 그림 두 파일 (이름만 달라요)
    write_fs(page, '내 그림/char_A_01.png', A1); write_fs(page, '내 그림/char_A_01 복사본.png', CP)   # 두 파일을 연 폴더
    open_bytes(page, 'char_A_01.png', A1); page.wait_for_timeout(300); clear_toasts(page)
    open_bytes(page, 'char_A_01 복사본.png', CP); page.wait_for_selector('.toast >> text=보관함 것 쓰기'); page.wait_for_timeout(200)
    key(page, 'Control+0'); page.wait_for_timeout(200)
    o = P(page, "(() => { const v = __potato.image.view, b = __potato.image.viewWrap().querySelector('canvas').getBoundingClientRect(); return { l: b.left, t: b.top, ox: v.ox, oy: v.oy, z: v.zoom }; })()")
    at = lambda x, y: (o['l'] + o['ox'] + x * o['z'], o['t'] + o['oy'] + y * o['z'])
    pk = at(416, 1140)
    cov = P(page, "([x, y]) => { const t = document.querySelector('.toast.act'); if (!t) return null; const r = t.getBoundingClientRect(); return r.left < x && x < r.right && r.top < y && y < r.bottom; }", list(pk))
    hit = P(page, "([x, y]) => { const e = document.elementFromPoint(x, y); return e ? e.className : ''; }", list(pk))
    ok(cov is True and hit == 'viewport', '알림이 분홍 가운데 위에 떠 있어도, 그 자리를 누르면 그림판이 받아요', cov, hit)
    bh = P(page, "(() => { const b = document.querySelector('.toast .toast-act'), r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && e === b; })()")
    ok(bh, "알림 단추('보관함 것 쓰기')는 그대로 누를 수 있어요")
    # 보관함 것 쓰기: 같은 이름 탭을 만들지 않고, 고치지 않은 그림판에 ●를 붙이지 않아요
    page.click('.toast >> text=보관함 것 쓰기'); page.wait_for_timeout(400)
    t = tabs(page); ok(t == ['char_A_01', 'char_A_01 복사본'] and not dots(page), "탭 이름이 겹치지 않고 ●도 없어요", t, dots(page))
    ok(P(page, AC + ".src") == P(page, MEDIA + ".find(m => m.name === 'char_A_01.png').id") and P(page, MEDIA + ".length") == 1, '복사본 탭은 보관함의 그림을 쓰고, 새로 넣은 것은 뺐어요', P(page, MEDIA + ".map(m => m.name)"))
    key(page, 'Control+z'); page.wait_for_timeout(300)
    ok(not dots(page) and P(page, MEDIA + ".length") == 2, '되돌려도 ●가 붙지 않아요', dots(page))
    key(page, 'Control+Shift+z'); page.wait_for_timeout(300)
    clear_toasts(page); P(page, "__potato.run('file.saveChanged')"); page.wait_for_timeout(500)
    ok('고친 그림판이 없어요' in toasts(page) and files(page) == ['내 그림/char_A_01 복사본.png', '내 그림/char_A_01.png'], '고친 그림판 모두 저장(Ctrl+S)은 손대지 않은 복사본 탭을 저장하지 않아요', toasts(page), files(page))
    # 열린 그림판 모두 저장(Ctrl+Alt+S): 탭마다 제 이름의 파일에 (예전에는 두 탭 이름이 같아서 'char_A_01(2).png'가 하나 더 생겼어요)
    clear_toasts(page); P(page, "{ window.__sa = __potato.run('file.saveAll'); }")
    page.wait_for_selector('.dlg >> text=그림 저장 설정'); page.click('.dlg-foot >> text=저장하기')
    page.wait_for_selector('.dlg >> text=원래 파일을 덮어쓸까요?'); page.click('.dlg-foot >> text=덮어쓰기'); wait_toast(page, "그림 2장을 '내 그림'에 저장했어요"); P(page, "window.__sa")
    ok(files(page) == ['내 그림/char_A_01 복사본.png', '내 그림/char_A_01.png'], '열린 그림판 모두 저장도 번호 붙은 사본을 만들지 않아요', files(page))
    # 알림이 떠 있어도 그 밑을 흰칠 채우기로 누르면 채워지고, 알림은 사라져요
    clear_toasts(page); open_bytes(page, 'char_A_01 복사본.png', CP); page.wait_for_selector('.toast >> text=보관함 것 쓰기'); page.wait_for_timeout(200)
    key(page, 'Control+0'); page.wait_for_timeout(200)
    o = P(page, "(() => { const v = __potato.image.view, b = __potato.image.viewWrap().querySelector('canvas').getBoundingClientRect(); return { l: b.left, t: b.top, ox: v.ox, oy: v.oy, z: v.zoom }; })()")
    pk = at(416, 1140); cid = P(page, AC + ".id"); p0 = P(page, PINK, cid)
    under = P(page, "([x, y]) => { const t = document.querySelector('.toast.act'); if (!t) return null; const r = t.getBoundingClientRect(); return r.left < x && x < r.right && r.top < y && y < r.bottom; }", list(pk))
    key(page, 'Shift+K'); page.wait_for_timeout(200); page.mouse.click(*pk); page.wait_for_timeout(1500)
    p1 = P(page, PINK, cid)
    ok(under is True and p0 > 20000 and p1 == 0, '알림 밑의 분홍 가운데를 흰칠 채우기로 누르면 채워져요', under, p0, p1)
    page.wait_for_timeout(300)
    ok(page.locator('.toast >> text=보관함 것 쓰기').count() == 0, '그림판을 누르면 같은 그림 알림은 사라져요', toasts(page))
    # 명령 찾기: 글씨 크기
    for q in ('글씨', '글자 크기'):
        page.locator('.viewport').focus(); page.keyboard.press('Control+k'); page.wait_for_selector('.pal-input', timeout=5000)
        page.keyboard.type(q); page.wait_for_timeout(250)
        items = P(page, "[...document.querySelectorAll('.pal-item .pal-title')].map(e => e.textContent)")
        ok('설정…' in items, f"명령 찾기에서 '{q}'로 설정을 찾아요 (글씨 크기)", items[:5])
        page.keyboard.press('Escape'); page.wait_for_timeout(150)
    ok(not page.errs, '화면 오류가 없어요', page.errs)
    br.close()


def sD():
    print('D. MV 꾸미기 창 글은 해요체')
    src = HERE.parent / 'src'
    bad = [(p.name, m) for p in (src / 'rooms' / 'video.js', src / 'core' / 'mvstudio.js', src / 'core' / 'mvbeats.js') for m in re.findall(r"[가-힣]+니다[.'\s]", p.read_text())]
    ok(not bad, '합니다체 글이 없어요', bad)


if __name__ == '__main__':
    only = sys.argv[1:]
    with sync_playwright() as pw:
        for name, f in (('A', sA), ('B', sB), ('C', sC)):
            if not only or name in only: f(pw)
    if not only or 'D' in only: sD()
    print('틀림 %d개' % len(FAIL) if FAIL else '모두 맞아요', *FAIL, sep='\n  ')
    sys.exit(1 if FAIL else 0)
