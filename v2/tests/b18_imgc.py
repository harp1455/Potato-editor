"""베타 17 검수 고침 3차: 그림판에서 고친 그림·저장 덮어쓰기·R2 임시 저장 한도 (python3 -I tests/b18_imgc.py [s1 s2 s3 s4])
1. 따라 할 그림판이 바로 그 (자동 흰칠한) 그림판이면, 일괄 처리(보관함·R2)·미리 보기·그림판으로 열어 검토하기에서 자동 흰칠까지 가린 그대로 나가요.
   다른 그림은 그 그림판을 따라 해도 자동 흰칠은 따라 하지 않아요. 영상 작업실의 '고른 그림 얹기'도 장면 놓기처럼 한 번 물어요
2. 덮어쓰기 창: 체크 칸이 있는 창에서도 같은 이름 덮어쓰기를 기억한다고 알려요. 덮을 파일이 원래 그림이 아니어도 그 안의 NAI 정보가 없어지면 물어요
98. R2 연결 설정의 임시 저장 한도도 앱의 크기 글과 같은 셈 (1MB = 1,000,000바이트)이에요"""
import base64
import importlib.util
import io
import json
import struct
import sys
import zlib
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
PAGE = 'file://' + str(HERE.parent.parent / 'dist' / 'v2' / 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"


def ok(c, what, *more):
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:600] for m in more]), flush=True)
    if not c: FAIL.append(what)


def start(pw):
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1); page = ctx.new_page(); page.set_default_timeout(30000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.batch && __potato.fit && __potato.picked && __potato.video && __potato.packs")
    P(page, "__potato.settings.set('room', 'image')")
    return br, page


toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')")
clear_toasts = lambda page: P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
dlg_text = lambda page: P(page, "[...document.querySelectorAll('.dlg')].map(d => d.innerText.replace(/\\s+/g, ' ')).join(' || ')")
SETB = "p => __potato.settings.set('batch', { ...(__potato.settings.get('batch') || {}), ...p })"
MAKE = """async ([specs, o]) => { const files = [];
  for (const [n, w, hh, col] of specs) { const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, w, hh); files.push(new File([await new Promise(r => c.toBlob(r, 'image/png'))], n, { type: 'image/png' })); }
  const before = __potato.state.project.media.length; await __potato.image.importFiles(files, o);
  return Object.fromEntries(__potato.state.project.media.slice(before).filter(m => !m.hidden).map(m => [m.name, m.id])); }"""
PIX = """async ([id, x, y]) => { const b = await __potato.store.mediaBlob(id), bmp = await createImageBitmap(b), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0); return [...g.getImageData(x, y, 1, 1).data]; }"""
# 지금 그림판에 자동 흰칠 레이어 (이미지 작업실의 자동 흰칠과 같은 모양: 가운데 흰 네모만 든 그림 레이어, cz = 자기 id, 검토 끝)
AUTO = """async () => { const P = __potato.state.project, c = P.canvases.find(c => c.id === P.activeCanvas), t = document.createElement('canvas'); t.width = c.w; t.height = c.h;
  const g = t.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(100, 75, 200, 150); const b = await new Promise(r => t.toBlob(r, 'image/png'));
  const n = await __potato.image.layerFromBlob(c, b, c.name + ' 흰칠', { hidden: true }); n.cz = n.id; c.czr = { ok: true, hit: true }; __potato.store.commit('시험: 자동 흰칠'); return n.id; }"""
pink = lambda px: px[0] > 230 and px[1] < 60 and px[2] > 100
white = lambda px: min(px[:3]) >= 248
blue = lambda px: px[2] > 180 and px[0] < 60


def run_bin(page, ids, extra):   # 고른 그림을 일괄 처리해서 보관함 새 폴더로. 새로 생긴 보관함 그림 [id, 이름]
    P(page, "ids => { __potato.picked.clear(); ids.forEach(i => __potato.picked.add(i)); __potato.emit(); }", ids)
    P(page, SETB, {'from': 'picked', 'out': 'bin', 'cz': False, 'bg': False, 'line': '', 'up': 0, 'size': '', 'fmt': 'same', 'edits': 'canvas', 'wm': {'on': False}, 'adj': {'on': False}, 'cap': {'on': False}, **extra})
    m0 = P(page, "__potato.state.project.media.length"); clear_toasts(page); page.wait_for_timeout(200)
    P(page, "__potato.run('batch.run')")
    page.wait_for_function("[...document.querySelectorAll('.toast')].some(e => /넣었어요|하지 못했어요|처리하지 못했어요/.test(e.textContent))", timeout=90000); page.wait_for_timeout(200)
    return P(page, "n => __potato.state.project.media.slice(n).filter(m => !m.hidden).map(m => [m.id, m.name])", m0)


# ===== 1) 따라 할 그림판 = 바로 그 자동 흰칠한 그림판 (보관함·미리 보기·영상 얹기) =====
def s1(pw):
    print('1) 따라 하기(바로 그 그림판) + 자동 흰칠')
    br, page = start(pw)
    try:
        I = P(page, MAKE, [[['가린.png', 400, 300, 'rgb(255,0,128)']], {'asNew': True}]); aid = I['가린.png']; page.wait_for_timeout(400)
        P(page, AUTO); page.wait_for_timeout(200)
        J = P(page, MAKE, [[['파랑.png', 400, 300, 'rgb(0,60,220)']], {'lib': True}]); bid = J['파랑.png']
        ok(P(page, AC + ".name") == '가린' and P(page, AC + ".layers.filter(l => l.cz === l.id).length") == 1, '지금 그림판이 자동 흰칠한 그 그림판', P(page, AC + ".layers"))
        P(page, "__potato.settings.set('room', 'batch')"); page.wait_for_selector('.batch-row')
        WM = {'on': True, 'kind': 'text', 'text': 'WM', 'pos': 'tl', 'op': 100}
        for label, extra in (('따라 하기 + 워터마크', {'follow': True, 'src': 'live', 'wm': WM}), ('따라 하기만', {'follow': True, 'src': 'live'})):
            out = run_bin(page, [aid, bid], extra); t = toasts(page)
            ok(len(out) == 2, label + ': 두 장 다 나와요', out, t)
            if len(out) == 2:
                a = P(page, PIX, [out[0][0], 200, 150]); b = P(page, PIX, [out[1][0], 200, 150]); corner = P(page, PIX, [out[0][0], 390, 290])
                ok(white(a) and pink(corner), label + ': 자동 흰칠한 그림은 가운데가 가린 그대로 (구석은 원래 색)', a, corner)
                ok(blue(b), label + ': 다른 그림은 그 그림판의 자동 흰칠을 따라 하지 않아요', b)
            ok('그림판에서 고친 1장은 고친 대로 했어요' in t, label + ': 끝 알림에 고친 대로 했다고 나와요', t)
        # 미리 보기도 가린 그대로 (화면 칸 글과 맞아요)
        P(page, "ids => { __potato.picked.clear(); ids.forEach(i => __potato.picked.add(i)); __potato.emit(); }", [aid])
        P(page, SETB, {'from': 'picked', 'follow': True, 'src': 'live', 'edits': 'canvas', 'wm': WM})
        page.wait_for_selector('[data-k="fxPreview"]'); page.wait_for_function("(() => { const s = __potato.fit.fx.previewState(); return !s.busy && s.text.includes('입혀 본'); })()", timeout=30000); page.wait_for_timeout(400)
        rows = P(page, "[...document.querySelectorAll('.batch-row')].map(r => r.innerText.replace(/\\s+/g, ' ')).filter(t => /그림판에서 고친 그림/.test(t))")
        pv = P(page, "(() => { const c = document.querySelector('[data-k=fxPreview]'), g = c.getContext('2d'); return [...g.getImageData(Math.round(c.width / 2), Math.round(c.height / 2), 1, 1).data]; })()")
        ok(rows and '가린 것까지' in rows[0] and white(pv), "화면 칸은 '가린 것까지 처리해요', 미리 보기 가운데도 흰칠", rows, pv)
        # 영상 작업실: 보관함에서 고른 그림을 장면 위에 얹기 → 한 번 물어요
        P(page, "__potato.settings.set('room', 'video')"); page.wait_for_timeout(400)
        G = P(page, MAKE, [[['바탕.png', 400, 300, 'rgb(0,0,200)']], {'lib': True}])
        P(page, "id => { window.__pv = __potato.video.placeFromBin([id]); }", G['바탕.png']); P(page, "window.__pv"); page.wait_for_timeout(300)
        n0 = P(page, "(__potato.state.project.sequences || []).flatMap(s => s.overs || []).length")
        P(page, "id => { __potato.picked.clear(); __potato.picked.add(id); __potato.emit(); }", aid)
        P(page, "__potato.run('video.addOver')"); page.wait_for_selector('.dlg >> text=그림판에서 고친 그림이 있어요')
        page.click('.dlg-foot >> text=그만두기'); page.wait_for_timeout(300)
        ok(P(page, "(__potato.state.project.sequences || []).flatMap(s => s.overs || []).length") == n0, '얹기: 그만두면 아무것도 얹지 않아요')
        P(page, "__potato.run('video.addOver')"); page.wait_for_selector('.dlg >> text=그림판에서 고친 그림이 있어요')
        page.click('.dlg-foot >> text=그림판에서 고친 대로'); page.wait_for_function("n => (__potato.state.project.sequences || []).flatMap(s => s.overs || []).length > n", arg=n0); page.wait_for_timeout(200)
        ov = P(page, "(__potato.state.project.sequences || []).flatMap(s => s.overs || []).map(o => o.mediaId)")
        ok(ov[-1] != aid and white(P(page, PIX, [ov[-1], 200, 150])), "얹기: '그림판에서 고친 대로'는 가린 그대로 얹어요", ov, aid)
        P(page, "__potato.run('video.addOver')"); page.wait_for_selector('.dlg >> text=그림판에서 고친 그림이 있어요')
        page.click('.dlg-foot >> text=원래 그림으로'); page.wait_for_function("n => (__potato.state.project.sequences || []).flatMap(s => s.overs || []).length > n + 1", arg=n0)
        ov = P(page, "(__potato.state.project.sequences || []).flatMap(s => s.overs || []).map(o => o.mediaId)")
        ok(ov[-1] == aid, "얹기: '원래 그림으로'를 고르면 원래 그림 그대로", ov)
        ok(not page.errs, '1: 화면 오류 없음', page.errs)
    finally:
        br.close()


# ===== 2) 일괄 처리 → R2 (가짜 R2), 따라 하기(바로 그 그림판) =====
def s2(pw):
    print('2) 일괄 처리 → R2, 따라 하기(바로 그 그림판) + 자동 흰칠')
    spec = importlib.util.spec_from_file_location('r2mock', str(HERE / 'r2mock.py')); r2mock = importlib.util.module_from_spec(spec); spec.loader.exec_module(r2mock)
    def png(col):
        b = io.BytesIO(); Image.new('RGBA', (400, 300), (*col, 255)).save(b, 'PNG'); return b.getvalue()
    center = lambda body: Image.open(io.BytesIO(body)).convert('RGB').getpixel((200, 150))
    m = r2mock.Mock(); m.put('DH/01.png', png((255, 0, 128)), 'image/png'); m.put('DH/02.png', png((0, 60, 220)), 'image/png')
    br, page = start(pw)
    try:
        SETUP = """async ([url, ak, sk]) => { const v = __potato.r2.vault, p = v.saveProfile({ name: '시험', account: 'acc', bucket: 'assets', endpoint: url, publicUrl: url + '/pub' });
          await v.setSecret(p.id, ak, sk); v.setCurrent(p.id); const c = await v.clientOf(p.id), all = await c.listAll('DH/');
          const r = await __potato.r2.ui.importObjects(p.id, all, { client: c }); return r.made.map(m => [m.r2.k, m.id]); }"""
        ids = dict(P(page, SETUP, [m.url, r2mock.AK, r2mock.SK]))
        P(page, "id => __potato.image.openMedias([id])", ids['DH/01.png']); page.wait_for_function("__potato.state.project.canvases.length === 1"); page.wait_for_timeout(300)
        P(page, AUTO); page.wait_for_timeout(200)
        fid = P(page, "__potato.state.project.folders.find(f => f.name === 'DH' && !f.parent).id")
        P(page, "__potato.settings.set('room', 'batch')"); page.wait_for_selector('.batch-row')
        P(page, SETB, {'from': fid, 'cz': False, 'bg': False, 'line': '', 'up': 0, 'size': '', 'fmt': 'same', 'out': 'r2', 'edits': 'canvas', 'follow': True, 'src': 'live', 'wm': {'on': True, 'kind': 'text', 'text': 'WM', 'pos': 'tl', 'op': 100}, 'adj': {'on': False}, 'cap': {'on': False}})
        page.wait_for_function("document.querySelector('select[data-k=out]')?.value === 'r2'"); page.wait_for_timeout(200)
        P(page, "__potato.run('batch.run')"); page.wait_for_selector('.r2-dep', timeout=60000); page.wait_for_timeout(400)
        dst = P(page, "document.querySelector('.r2-dep [data-k=dst]')?.value").strip('/')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows', timeout=60000)
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')", timeout=60000)
        got = m.keys(dst + '/')
        ok(got == [dst + '/01.png', dst + '/02.png'], 'R2: 두 장 다 올라가요', got)
        if len(got) == 2:
            a, b = center(m.objs[dst + '/01.png']['body']), center(m.objs[dst + '/02.png']['body'])
            ok(white(a), 'R2: 자동 흰칠한 그림은 가린 그대로 올라가요', a)
            ok(blue(b), 'R2: 다른 그림은 그대로 (자동 흰칠을 따라 하지 않아요)', b)
        ok(not page.errs, '2: 화면 오류 없음', page.errs)
    finally:
        br.close(); m.close()


# ===== 3) 그림판으로 열어서 검토하기, 따라 하기(바로 그 그림판): 연 그림판에도 자동 흰칠이 남아요 =====
PUT = "(async ids => { const P = __potato.packs; for (const f of P.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(%s)"
def s3(pw):
    print('3) 그림판으로 열어서 검토하기 + 따라 하기(바로 그 그림판)')
    br, page = start(pw)
    try:
        P(page, PUT % "['czWasm', 'czM_deep', 'czM_deepn', 'czM_segN', 'czM_segM', 'czM_samE', 'czM_samD']")   # 받은 것처럼만 (진짜 팩은 받지 않아요)
        P(page, "(() => { __potato.batch.AI.packs = async () => true; __potato.batch.AI.cz = async c => { const m = document.createElement('canvas'); m.width = c.width; m.height = c.height; return { canvas: m, found: 0 }; }; })()")   # 이번엔 못 찾아요: 예전 흰칠을 그대로 둬요
        I = P(page, MAKE, [[['가린.png', 400, 300, 'rgb(255,0,128)']], {'asNew': True}]); aid = I['가린.png']; page.wait_for_timeout(400)
        cz = P(page, AUTO); page.wait_for_timeout(200); c0 = P(page, AC + ".id")
        P(page, "__potato.settings.set('room', 'batch')"); page.wait_for_selector('.batch-row')
        P(page, "ids => { __potato.picked.clear(); ids.forEach(i => __potato.picked.add(i)); __potato.emit(); }", [aid])
        P(page, SETB, {'from': 'picked', 'out': 'bin', 'cz': True, 'review': True, 'revIn': 'tabs', 'follow': True, 'src': 'live', 'edits': 'canvas', 'bg': False, 'line': '', 'up': 0, 'size': '', 'wm': {'on': False}, 'adj': {'on': False}, 'cap': {'on': False}})
        clear_toasts(page); P(page, "__potato.run('batch.run')")
        page.wait_for_function("c0 => __potato.state.project.canvases.length === 2 && __potato.state.project.activeCanvas !== c0", arg=c0, timeout=30000)
        page.wait_for_function("[...document.querySelectorAll('.toast')].some(e => /흰칠/.test(e.textContent))", timeout=30000)
        czm = P(page, "id => __potato.state.project.canvases.flatMap(c => c.layers).find(l => l.id === id).mediaId", cz)
        L = P(page, AC + ".layers.map(l => [l.mediaId, l.visible !== false])")
        ok(len(L) == 2 and L[0][0] == aid and L[1] == [czm, True], '연 그림판에도 그 그림판의 자동 흰칠이 그대로 있어요 (못 찾아도 가린 그대로)', L, toasts(page))
        m0 = P(page, "__potato.state.project.media.length"); clear_toasts(page)
        P(page, "__potato.run('batch.finishTabs')"); page.wait_for_selector('.dlg >> text=확인하지 않은 그림판이 있어요'); page.click('.dlg-foot >> text=그래도 내보내기')
        page.wait_for_function("[...document.querySelectorAll('.toast')].some(e => /넣었어요/.test(e.textContent))", timeout=60000)
        out = P(page, "n => __potato.state.project.media.slice(n).filter(m => !m.hidden).map(m => m.id)", m0)
        ok(len(out) == 1 and white(P(page, PIX, [out[0], 200, 150])), '일괄 처리 마저 하기: 가린 그대로 나가요', out, toasts(page))
        ok(not page.errs, '3: 화면 오류 없음', page.errs)
    finally:
        br.close()


# ===== 4) 덮어쓰기 창 (검수 2번)과 R2 임시 저장 한도 글 (검수 98번) =====
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
def solid(w, h, rgba, text=None):
    txt = b''.join(chunk(b'tEXt', k.encode() + b'\x00' + v.encode('utf-8')) for k, v in (text or {}).items())
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + txt + chunk(b'IDAT', zlib.compress((b'\x00' + bytes(rgba) * w) * h, 1)) + chunk(b'IEND', b'')
def texts(data):
    out, p = [], 8
    while p + 12 <= len(data):
        n = struct.unpack('>I', data[p:p + 4])[0]; t = data[p + 4:p + 8]
        if t in (b'tEXt', b'iTXt', b'zTXt'): out.append(data[p + 8:p + 8 + n].split(b'\x00')[0].decode())
        if t == b'IEND': break
        p += 12 + n
    return out
NAI_TEXT = {'Title': 'NovelAI generated image', 'Description': 'muscular man, secret prompt', 'Software': 'NovelAI', 'Source': 'NovelAI Diffusion V4.5 4BDE2A90', 'Comment': json.dumps({'prompt': 'muscular man, secret prompt', 'seed': 1})}
FAKE = """() => { window.FS = {}; window.DIRS = {};
  const dir = path => ({ kind: 'directory', name: path.split('/').pop(), __p: path, async isSameEntry(o) { return !!o && o.__p === path; },
    async getDirectoryHandle(n, o) { const p = path + '/' + n; if (!DIRS[p]) { if (!(o && o.create)) throw new DOMException('없어요', 'NotFoundError'); DIRS[p] = 1; } return dir(p); },
    async getFileHandle(n, o) { const p = path + '/' + n; if (!(p in FS)) { if (!(o && o.create)) throw new DOMException('없어요', 'NotFoundError'); FS[p] = null; }
      return { kind: 'file', name: n, async getFile() { return new File([FS[p] || new Uint8Array()], n); }, async createWritable() { const parts = []; return { async write(b) { parts.push(b); }, async close() { FS[p] = new Uint8Array(await new Blob(parts).arrayBuffer()); } }; } }; },
    async queryPermission() { return 'granted'; }, async requestPermission() { return 'granted'; } });
  window.showDirectoryPicker = async () => dir('내 그림'); }"""
def write_fs(page, path, data): P(page, "([p, b]) => { FS[p] = Uint8Array.from(atob(b), c => c.charCodeAt(0)); }", [path, base64.b64encode(data).decode()])
def read(page, path): return base64.b64decode(P(page, "p => { const u = FS[p] || new Uint8Array(); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }", path))
def open_new(page, name, data):
    n0 = P(page, "__potato.state.project.canvases.length")
    P(page, "async ([n, b]) => { await __potato.image.importFiles([new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n, { type: 'image/png' })], { asNew: true }); }", [name, base64.b64encode(data).decode()])
    page.wait_for_function("n => __potato.state.project.canvases.length > n", arg=n0, timeout=60000); page.wait_for_timeout(200)
def nudge(page, n):
    P(page, "n => { const p = __potato.state.project, c = p.canvases.find(c => c.name === n); p.activeCanvas = c.id; c.layers[0].x += 1; __potato.store.commit('시험: 옮기기'); }", n)
def s4(pw):
    print('4) 덮어쓰기 창 (2), R2 임시 저장 한도 (98)')
    br, page = start(pw)
    try:
        P(page, FAKE)
        P(page, "__potato.settings.set('imgSave', { fmt: 'same', q: 92, k: 1, meta: 'strip', suffix: '', clash: 'over', dirs: false, auto: false })")
        A = solid(300, 200, (200, 60, 40, 255), NAI_TEXT); write_fs(page, '내 그림/a.png', A); open_new(page, 'a.png', A)
        P(page, "__potato.run('file.saveCfg')"); page.wait_for_selector('.dlg >> text=그림 저장 설정')
        page.locator('.dlg .save-where').locator('xpath=following-sibling::button[1]').click(); page.wait_for_function("!!__potato.state.project.saveTo"); page.wait_for_timeout(200); page.click('.dlg-foot >> text=확인'); page.wait_for_timeout(150)
        nudge(page, 'a'); clear_toasts(page); P(page, "__potato.run('file.saveCur')"); page.wait_for_selector('.dlg >> text=원래 파일을 덮어쓸까요?')
        t = dlg_text(page)
        ok('NAI 정보(프롬프트·설정)가 지워져요' in t and '다음부터 같은 이름은 묻지 않고 덮어써요' in t and page.locator('.dlg [aria-label="다음부터 이런 덮어쓰기는 묻지 않기"]').count() == 1,
           '2: 체크 칸이 있는 창에도 같은 이름 덮어쓰기는 기억한다고 나와요', t)
        page.click('.dlg-foot >> text=덮어쓰기'); page.wait_for_function("[...document.querySelectorAll('.toast')].some(e => e.textContent.includes(\"'a.png'\"))")
        ok(P(page, "__potato.settings.get('imgSave').overOk") == ['over'] and texts(read(page, '내 그림/a.png')) == [], '2: 덮어쓰기 → 같은 이름만 기억 (NAI 정보는 지워졌어요)', P(page, "__potato.settings.get('imgSave').overOk"))
        # 같은 이름이지만 원래 그림이 아닌 파일, 그 안에 NAI 정보: 같은 이름을 답했어도 물어요
        E_disk = solid(80, 80, (5, 200, 5, 255), NAI_TEXT); write_fs(page, '내 그림/e.png', E_disk); open_new(page, 'e.png', solid(90, 90, (200, 5, 5, 255)))
        nudge(page, 'e'); clear_toasts(page); P(page, "__potato.run('file.saveCur')"); page.wait_for_selector('.dlg >> text=원래 파일을 덮어쓸까요?', timeout=15000)
        t = dlg_text(page); ok('이 그림판을 연 그림이 아닌데' in t and 'NAI 정보(프롬프트·설정)가 들어 있어요' in t, '2: 원래 그림이 아닌 파일도 NAI 정보가 없어지면 물어요', t)
        page.click('.dlg-foot >> text=취소'); page.wait_for_timeout(300)
        ok(read(page, '내 그림/e.png') == E_disk, '2: 취소하면 그 파일은 그대로', texts(read(page, '내 그림/e.png')))
        # NAI 정보를 남기는 설정이고 새 파일에도 NAI 정보가 남으면, 같은 이름을 답한 뒤로는 묻지 않아요 (늘 묻지 않게)
        P(page, "__potato.settings.set('imgSave', { ...__potato.settings.get('imgSave'), meta: 'keep' })")
        F_disk = solid(70, 70, (9, 9, 200, 255), NAI_TEXT); write_fs(page, '내 그림/f.png', F_disk); open_new(page, 'f.png', solid(60, 60, (9, 200, 9, 255), NAI_TEXT))
        nudge(page, 'f'); clear_toasts(page); P(page, "__potato.run('file.saveCur')"); page.wait_for_function("[...document.querySelectorAll('.toast')].some(e => e.textContent.includes(\"'f.png'\"))", timeout=15000)
        ok(page.locator('.dlg').count() == 0 and 'Comment' in texts(read(page, '내 그림/f.png')), '2: 새 파일에도 NAI 정보가 남으면 같은 이름 답대로 덮어요', texts(read(page, '내 그림/f.png')))
        # 98: 임시 저장 한도 글
        P(page, "__potato.run('r2.settings')"); page.wait_for_selector('.r2-cache'); page.wait_for_timeout(600)
        line = P(page, "document.querySelector('.r2-cache').innerText.replace(/\\s+/g, ' ')")
        ok('한도 1.0GB' in line and 'MB.' not in line, '98: 임시 저장 한도도 앱의 크기 글처럼 (1.0GB, 붙여 써요)', line)
        ok(not page.errs, '4: 화면 오류 없음', page.errs)
    finally:
        br.close()


with sync_playwright() as pw:
    for f in (sys.argv[1:] or ['s1', 's2', 's3', 's4']):
        try: globals()[f](pw)
        except Exception as ex: ok(False, f + ' 도중 멈춤', repr(ex)[:800])
print('틀린 것', len(FAIL), FAIL) if FAIL else print('모두 통과')
sys.exit(1 if FAIL else 0)
