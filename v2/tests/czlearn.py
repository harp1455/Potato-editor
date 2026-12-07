# 흰칠 모델 직접 가르치기 시험 (팩 없이, 흉내 낸 AI로)
#   - 학습 자료 내보내기: 확인 끝난 그림판만(흰칠 없는 그림도), 흰칠을 뺀 원래 그림(원래 크기, NAI 정보 없이), 찾기(상자)·모양(다각형) 라벨,
#     부위 정하기(자동 흰칠이 적어 둔 부위 점 → 레이어를 뒤집어도 따라감, 손으로 칠한 흰칠은 고른 기본 부위), 학습용·확인용 나누기, data.yaml, 학습 도구 파일(CRLF .bat 등), 이름 고정
#   - 내 검열 모델: 넣기(한 번 돌려 보고 자리 정하기), 맞지 않는 모델 알림, 기본/내 모델 바꾸기(올린 모델 내려놓기), 지우기, 설정 칸, 비교하기
#   python3 -I tests/czlearn.py
import base64, io, json, os, re, struct, sys, tempfile, zipfile, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
def png_bytes(w, h, f, text=None):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    extra = chunk(b'tEXt', b'Software\x00NovelAI') + chunk(b'tEXt', b'Comment\x00{"prompt": "secret prompt"}') if text else b''
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + extra + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')
def png_chunks(b):
    assert b[:8] == b'\x89PNG\r\n\x1a\n'; i, out = 8, []
    while i < len(b): n = struct.unpack('>I', b[i:i + 4])[0]; out.append((b[i + 4:i + 8], b[i + 8:i + 8 + n])); i += 12 + n
    return out
def jpg_size(b):
    assert b[:2] == b'\xff\xd8'; i = 2
    while i < len(b):
        m, n = b[i + 1], struct.unpack('>H', b[i + 2:i + 4])[0]
        if 0xc0 <= m <= 0xcf and m not in (0xc4, 0xc8, 0xcc): return struct.unpack('>HH', b[i + 5:i + 9])[::-1]
        i += 2 + n
D = tempfile.mkdtemp(); FILES = []
for name, w, h, rgb in [('pic_a', 240, 180, (40, 90, 220)), ('pic_b', 200, 260, (30, 160, 70)), ('빈그림', 160, 120, (200, 60, 40))]:
    p = os.path.join(D, name + '.png'); open(p, 'wb').write(png_bytes(w, h, lambda x, y, c=rgb: c + (255,), True)); FILES.append(p)
# 흉내 낸 ONNX 파일: 머리(ir·그래프·opset)와 적어 둔 정보(metadata_props)만. producer 이름(FAKE:…)으로 흉내 일꾼이 돌려줄 모양을 골라요
def varint(n):
    o = b''
    while True:
        b = n & 127; n >>= 7; o += bytes([b | (128 if n else 0)])
        if not n: return o
ld = lambda f, b: varint(f * 8 + 2) + varint(len(b)) + b
def onnx(kind, meta=()):
    return b'\x08\x09' + ld(2, ('FAKE:' + kind).encode()) + ld(7, b'\x0a\x01x' * 50) + ld(8, b'\x08\x14') + b''.join(ld(14, ld(1, k.encode()) + ld(2, v.encode())) for k, v in meta)
DETN = ('names', "{0: 'nipple_f', 1: 'penis', 2: 'pussy'}")
SEGN = ('names', "{0: 'anus', 1: 'nipple', 2: 'penis', 3: 'vagina', 4: 'female face', 5: 'male face', 6: 'pubic hair'}")
P = lambda page, js: page.evaluate(js)
toasts = lambda page: page.evaluate("[...document.querySelectorAll('.toast')].map(t => t.innerText)")
def wait_toast(page, text, ms=8000): page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)
PUT = "(async ids => { const P = __potato.packs; for (const f of P.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(%s)"
# 흉내 낸 자동 흰칠: 폭 240 그림은 덩어리 둘(왼쪽 위 = 항문으로 찾음, 오른쪽 아래 = 부위 모름), 폭 200은 하나(남성 성기), 폭 160은 못 찾음
CZ = """(() => { window.F = { calls: [], mine: [] }; __potato.ai.aiHooks.czr.CZ.mask = async (src, j, say) => {
  F.calls.push(src.width); F.mine.push(__potato.ai.aiHooks.czl.useMine('det'));
  const W = src.width, H = src.height, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#fff';
  if (W === 240) { g.fillRect(24, 18, 48, 36); g.fillRect(156, 120, 36, 36); return { canvas: c, found: 100, parts: [{ c: 'anus', u: 48 / 240, v: 36 / 180 }, { c: null, u: 174 / 240, v: 138 / 180 }] }; }
  if (W === 200) { g.fillRect(40, 52, 60, 78); return { canvas: c, found: 100, parts: [{ c: 'penis', u: 0.35, v: 0.35 }] }; }
  return { canvas: c, found: 0 }; }; })()"""
# 흉내 낸 AI 일꾼: 모델 올리기를 적어 두고(바이트 크기), 살펴보기(probe)는 FAKE:… 이름대로 결과 모양을 돌려줘요
FAKE = """(() => { window.L = []; __potato.ai.aiFake(async m => {
    if (m.t === 'init') return { ep: 'wasm', threads: 1 };
    if (m.t === 'load') { L.push([m.key, m.bytes.byteLength]); return { ep: 'wasm' }; }
    if (m.t === 'probe') { const k = (new TextDecoder().decode(m.bytes).match(/FAKE:(\\w+)/) || [])[1], A = 40 * 52 + 20 * 26 + 10 * 13;
      if (k === 'fixed') throw new Error('Got invalid dimensions for input: images for the following indices index: 3 Got: 416 Expected: 640');
      const o = { det: [[1, 7, A]], seg: [[1, 43, A], [1, 32, 80, 104]], e2e: [[1, 300, 6]], cls5: [[1, 9, A]] }[k];
      return { inputs: ['images'], outputs: o.map((_, i) => 'output' + i), runs: [o.map((d, i) => ({ name: 'output' + i, dims: d }))] }; }
    throw new Error('흉내 못 냄 ' + m.t); }); })()"""
CVS = "__potato.state.project.canvases"
CA, CB, CE = [f"__potato.state.project.canvases.find(c => c.name.startsWith('{n}'))" for n in ('pic_a', 'pic_b', '빈그림')]
HK = "__potato.ai.aiHooks.czl"

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    page.wait_for_function("__potato.ai && __potato.ai.aiHooks.czr && __potato.ai.aiHooks.czl && __potato.packs && __potato.store && __potato.image")
    P(page, PUT % "['czWasm', 'czM_deep', 'czM_deepn', 'czM_segN', 'czM_samE', 'czM_samD']"); P(page, CZ); P(page, FAKE)
    P(page, "window.showDirectoryPicker = undefined")
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(FILES); page.wait_for_function(CVS + ".length === 3 && __potato.state.bitmaps.size === 3")

    # ---- 1) 자동 흰칠이 부위 점을 레이어에 적어 둬요 (레이어 그림 비율) ----
    P(page, "__potato.ai.aiHooks.czr.censorTabs(%s.map(c => c.id))" % CVS)
    page.wait_for_function("__potato.ai.jobs.some(j => j.key === 'czTabs' && j.state === 'done')", timeout=20000); page.wait_for_timeout(200)
    cls = [P(page, c + ".layers.filter(l => l.czCls).map(l => l.czCls)") for c in (CA, CB, CE)]
    assert cls[0] == [[{'c': 'anus', 'u': 0.2, 'v': 0.2}]] and cls[1] == [[{'c': 'penis', 'u': 0.35, 'v': 0.35}]] and cls[2] == [], cls   # 부위를 모르는 덩어리는 적지 않아요
    # 첫 그림판: 바탕 그림을 좌우로 뒤집으면 흰칠과 부위 점이 따라가요. 손으로 칠한 도형 흰칠(cover)도 하나 얹어요
    P(page, "__potato.state.project.activeCanvas = %s.id; __potato.state.project.sel = %s.layers[0].id; __potato.emit()" % (CA, CA)); P(page, "__potato.run('layer.flipX')"); page.wait_for_timeout(200)
    assert P(page, CA + ".layers[1].flipX") is True
    P(page, """(async () => { const c = %s, t = document.createElement('canvas'); t.width = 30; t.height = 20; const g = t.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 30, 20);
      const l = await __potato.image.layerFromBlob(c, await new Promise(r => t.toBlob(r, 'image/png')), '흰칠', { x: 100, y: 10, hidden: true }); l.cover = true; await __potato.store.ensureBitmap(l.mediaId); __potato.store.commit('흰칠'); })()""" % CA)
    page.wait_for_function(CA + ".layers.length === 3")
    # 확인 끝: 첫 그림판과 흰칠 없는 그림판만
    P(page, "%s.czr = { ok: true, hit: true }; %s.czr = { ok: true, hit: false }; __potato.store.commit('확인 끝')" % (CA, CE))

    # ---- 2) 내보내기 창 → ZIP ----
    page.click('.mb-item >> text=AI'); page.locator('.menu-item', has_text='자동 흰칠 더').hover(); page.click('.menu >> text=흰칠 모델 가르칠 자료 내보내기…')
    page.wait_for_selector('.dlg >> text=흰칠 모델 가르칠 자료 내보내기')
    dlg = page.locator('.dlg')
    assert '확인 끝난 그림판만 (2개' in dlg.inner_text() and '흰칠 있는 그림 1장, 흰칠 없는 그림 1장' in dlg.inner_text(), dlg.inner_text()
    dlg.locator('select[aria-label="손으로 칠한 흰칠"]').select_option('vagina')
    assert P(page, "__potato.settings.get('czLearn').cls") == 'vagina'
    with page.expect_download() as dl: page.click('.dlg-foot >> text=ZIP으로 받기')
    zpath = dl.value.path(); zname = dl.value.suggested_filename
    assert re.match(r'흰칠학습자료-\d{8}-\d{6}\.zip$', zname), zname
    wait_toast(page, '학습 자료를 ZIP으로 만들었어요: 그림 2장')
    z = zipfile.ZipFile(zpath); names = z.namelist()
    assert all(n.startswith('감자흰칠학습/') for n in names), names
    data = sorted({n.split('/')[1] for n in names if n.split('/')[1].startswith('data-')}); assert len(data) == 1 and re.match(r'data-\d{8}-\d{6}$', data[0]); R = '감자흰칠학습/' + data[0] + '/'
    rd = lambda n: z.read(n)
    # 학습 도구: .bat은 CRLF·BOM 없음, 읽어보기는 BOM, 코랩 노트는 JSON, train.py는 그대로
    bat = rd('감자흰칠학습/학습하기.bat'); assert bat.startswith(b'@echo off\r\n') and b'\r\n' in bat and re.search(rb'[^\r]\n', bat) is None and b'chcp 65001' in bat and b'.venv' in bat and b'train.py' in bat
    assert rd('감자흰칠학습/읽어보기.txt').startswith(b'\xef\xbb\xbf') and '학습하기.bat' in rd('감자흰칠학습/읽어보기.txt').decode('utf-8-sig')
    nb = json.loads(rd('감자흰칠학습/코랩에서-학습하기.ipynb')); assert nb['nbformat'] == 4 and any('train.py' in ''.join(c['source']) for c in nb['cells'])
    tp = rd('감자흰칠학습/train.py').decode(); assert 'def export(' in tp and "opset=T['opset']" in tp and 'ultralytics==' in tp
    # data.yaml: 부위 차례는 원래 모델과 똑같이
    dy, sy = rd(R + 'detect/data.yaml').decode(), rd(R + 'segment/data.yaml').decode()
    assert "names: ['nipple_f', 'penis', 'pussy']" in dy and 'nc: 3' in dy and 'train: images/train' in dy and 'val: images/val' in dy
    assert "names: ['anus', 'nipple', 'penis', 'vagina', 'female face', 'male face', 'pubic hair']" in sy and 'nc: 7' in sy
    # 그림: 확인 끝난 두 장만, 두 자료에 같은 그림. 학습용·확인용으로 나뉘어요 (둘 다 한쪽으로 몰리지 않게)
    imgs = sorted(n[len(R):] for n in names if n.startswith(R) and '/images/' in n)
    det_imgs = [n for n in imgs if n.startswith('detect/')]; assert len(det_imgs) == 2 and sorted(n.replace('detect/', 'segment/') for n in det_imgs) == [n for n in imgs if n.startswith('segment/')], imgs
    assert {n.split('/')[2] for n in det_imgs} == {'train', 'val'}, det_imgs
    base = {re.sub(r'-[0-9a-f]{8}\.jpg$', '', n.split('/')[-1]): n for n in det_imgs}; assert set(base) == {'pic_a', 'img'}, base   # 영문이 없는 이름(빈그림)은 img-서명
    for n in det_imgs:
        b = rd(R + n); assert jpg_size(b) in ((240, 180), (160, 120)) and b'NovelAI' not in b and b'secret prompt' not in b   # 원래 크기, NAI 정보 없이
        assert rd(R + n) == rd(R + n.replace('detect/', 'segment/'))
    lab = lambda task, n: rd(R + task + '/labels/' + n.split('/')[2] + '/' + n.split('/')[-1].replace('.jpg', '.txt')).decode()
    a, e = base['pic_a'], base['img']
    assert lab('detect', e) == '' and lab('segment', e) == ''   # 흰칠 없는 그림은 빈 라벨 (찾지 말아야 할 그림)
    dl_, sl = lab('detect', a).strip().split('\n'), lab('segment', a).strip().split('\n')
    # 찾기: 항문은 찾기 모델에 없어서 빠지고, 부위를 모르는 자동 흰칠·손으로 칠한 흰칠은 고른 기본 부위(성기(여) = pussy 2)
    boxes = sorted(tuple(round(float(v), 2) for v in l.split()[1:]) for l in dl_); assert [l.split()[0] for l in dl_] == ['2', '2'], dl_
    # 뒤집었으니 오른쪽 아래(156~192) → 왼쪽 아래(48~84), 손 흰칠은 x 100~130·y 10~30
    assert boxes == [(0.28, 0.77, 0.15, 0.2), (0.48, 0.11, 0.12, 0.11)], boxes
    segs = sorted(sl, key=lambda l: l.split()[0]); assert [l.split()[0] for l in segs] == ['0', '3', '3'], segs
    anus = [float(v) for v in segs[0].split()[1:]]; xs, ys = anus[0::2], anus[1::2]
    assert len(xs) >= 4 and 0.69 <= min(xs) <= 0.71 and 0.89 <= max(xs) <= 0.91 and 0.09 <= min(ys) <= 0.11 and 0.29 <= max(ys) <= 0.31, (xs, ys)   # 항문 흰칠(24~72)도 뒤집혀서 168~216
    info = json.loads(rd(R + 'info.json')); assert info['images'] == 2 and info['empty'] == 1 and info['parts'] == {'anus': 1, 'vagina': 2} and info['defaultPart'] == 'vagina' and info['scope'] == 'ok', info
    # 그림에는 흰칠이 없어요 (흰칠을 뺀 원래 그림)
    px = P(page, "(async () => { const r = await %s.sample(%s, { paint: true, cls: 'penis' }); return [r.pic.width, r.pic.height, ...r.pic.getContext('2d').getImageData(190, 40, 1, 1).data]; })()" % (HK, CA))
    assert px[:2] == [240, 180] and px[2:5] == [40, 90, 220], px

    # ---- 3) 열린 그림판 모두 + PNG: 세 장, NAI 글자 칸 없는 PNG, 이름은 지난번과 같아요 ----
    P(page, "__potato.run('ai.czLearn')"); page.wait_for_selector('.dlg >> text=흰칠 모델 가르칠 자료 내보내기')
    page.locator('.dlg select[aria-label="넣을 그림판"]').select_option('all'); page.locator('.dlg select[aria-label="그림 형식"]').select_option('png')
    assert '그림판 3개를 넣어요' in page.locator('.dlg').inner_text()
    with page.expect_download() as dl: page.click('.dlg-foot >> text=ZIP으로 받기')
    z2 = zipfile.ZipFile(dl.value.path()); R2 = [n for n in z2.namelist() if '/data-' in n][0].split('/')[1]
    pngs = [n for n in z2.namelist() if '/detect/images/' in n]; assert len(pngs) == 3 and all(n.endswith('.png') for n in pngs)
    for n in pngs:
        ch = png_chunks(z2.read(n)); assert [t for t, _ in ch if t not in (b'IDAT',)] == [b'IHDR', b'IEND'], [t for t, _ in ch]   # 글자 칸(tEXt)이 없어요
    old = {os.path.splitext(n.split('/')[-1])[0] for n in det_imgs}; new = {os.path.splitext(n.split('/')[-1])[0] for n in pngs}
    assert old < new and len(new) == 3, (old, new)   # 같은 그림은 같은 이름 (학습 도구가 나중 자료만 써요)
    pb = [n for n in pngs if 'pic_b' in n][0]; pbl = z2.read(pb.replace('/images/', '/labels/').replace('.png', '.txt')).decode().split()
    assert pbl[0] == '1' and [round(float(v), 2) for v in pbl[1:]] == [0.35, 0.35, 0.3, 0.3], pbl   # 자동 흰칠이 찾은 남성 성기 (penis 1)
    # 나누기는 늘 같아요
    assert P(page, "%s.splitOf(['a', 'b', 'c'])" % HK) == P(page, "%s.splitOf(['a', 'b', 'c'])" % HK) and 'val' in P(page, "%s.splitOf(['x1', 'x2'])" % HK)
    assert P(page, "%s.fileBase(%s) === %s.fileBase(%s)" % (HK, CA, HK, CA))

    # ---- 4) 내 검열 모델: 넣기 → 자리 정하기 ----
    def add(kind, meta=(), fname=None):
        b64 = base64.b64encode(onnx(kind, meta)).decode()
        return P(page, "(async () => { const u = Uint8Array.from(atob('%s'), c => c.charCodeAt(0)); return %s.addMine(new File([u], '%s', { type: 'application/octet-stream' })); })()" % (b64, HK, fname or kind + '.onnx'))
    assert add('det', [DETN, ('imgsz', '[640, 640]')], '내-찾기-모델.onnx') is True
    wait_toast(page, "'내-찾기-모델.onnx'을 내 찾기 모델로 넣고 켰어요")
    m = P(page, "__potato.settings.get('czMine')"); assert list(m) == ['det'] and m['det']['on'] is True and m['det']['name'] == '내-찾기-모델.onnx'
    size = len(onnx('det', [DETN, ('imgsz', '[640, 640]')]))
    assert P(page, "__potato.store.idb.get('blobs', 'czmine:det').then(b => b.size)") == size
    # 찾기에 쓰는 두 모델(deep·deepn) 모두 내 모델 바이트로 올라가요
    P(page, "L.length = 0"); P(page, "__potato.ai.aiLoad('deep').then(() => __potato.ai.aiLoad('deepn'))"); assert P(page, "L") == [['deep', size], ['deepn', size]], P(page, "L")
    assert add('seg', [SEGN, ('imgsz', '[640, 640]')]) is True and add('seg', [SEGN, ('imgsz', '[1280, 1280]')], 'big.onnx') is True
    m = P(page, "__potato.settings.get('czMine')"); assert sorted(m) == ['det', 'segM', 'segN'] and m['segM']['name'] == 'big.onnx' and m['segN']['name'] == 'seg.onnx'
    # 맞지 않는 모델은 알아듣게 거절해요 (넣지 않아요)
    for kind, meta, want in [('e2e', [], 'NMS'), ('cls5', [], '3가지'), ('fixed', [], '크기가 고정'), ('det', [('names', "{0: 'penis', 1: 'nipple_f', 2: 'pussy'}")], '부위 차례')]:
        assert add(kind, meta) is False, kind; wait_toast(page, want)
    assert P(page, "__potato.ai.aiHooks.czl.onnxMeta(new Uint8Array([1, 2, 3, 4, 5]))") is None
    assert P(page, "(async () => %s.addMine(new File([new Uint8Array(40)], 'x.onnx')))()" % HK) is False; wait_toast(page, 'ONNX 모델 파일(.onnx)이 아니에요')
    assert P(page, "(async () => %s.addMine(new File([new Uint8Array(40)], 'x.pt')))()" % HK) is False; wait_toast(page, '.onnx로 끝나는')
    assert sorted(P(page, "__potato.settings.get('czMine')")) == ['det', 'segM', 'segN']

    # ---- 5) 설정 칸: 기본/내 모델 바꾸기(올린 모델을 내려놓아요), 지우기 ----
    P(page, "__potato.run('ai.packs')"); page.wait_for_selector('.cz-mine .pack[data-slot="det"]')
    pane = page.locator('.cz-mine'); assert '내-찾기-모델.onnx' in pane.inner_text() and 'big.onnx' in pane.inner_text()
    P(page, "L.length = 0"); pane.locator('.pack[data-slot="det"] label', has_text='기본').click(); page.wait_for_timeout(150)
    assert P(page, "__potato.settings.get('czMine').det.on") is False and P(page, "%s.useMine('det')" % HK) is False
    P(page, "__potato.ai.aiLoad('deep')"); assert P(page, "L") == [['deep', 8]]   # 기본 모델(흉내 일꾼은 8바이트)로 다시 올려요
    s = P(page, "(() => { const A = { CZ_MODELS: { deep: { views: [1, 2, 3, 4] } } }; %s.syncMine(A); const a = A.CZ_MODELS.deep.views.length; __potato.settings.set('czMine', { ...__potato.settings.get('czMine'), det: { ...__potato.settings.get('czMine').det, on: true } }); %s.syncMine(A); const b = A.CZ_MODELS.deep.views; __potato.settings.set('czMine', { ...__potato.settings.get('czMine'), det: { ...__potato.settings.get('czMine').det, on: false } }); %s.syncMine(A); return [a, b, A.CZ_MODELS.deep.views.length]; })()" % (HK, HK, HK))
    assert s == [4, [['deep', False], ['deep', True]], 4], s   # 내 찾기 모델은 그대로·뒤집어 두 번만 봐요
    page.locator('.cz-mine .pack[data-slot="segM"] button', has_text='지우기').click(); page.click('.dlg-foot >> text=지우기'); page.wait_for_timeout(200)
    assert sorted(P(page, "__potato.settings.get('czMine')")) == ['det', 'segN'] and P(page, "__potato.store.idb.get('blobs', 'czmine:segM').then(b => !!b)") is False
    page.wait_for_function("!document.querySelector('.cz-mine').innerText.includes('big.onnx')")
    page.keyboard.press('Escape'); page.wait_for_timeout(100)

    # ---- 6) 비교하기: 지금 켠 쪽의 반대 모델로 찾고 나란히 보여 줘요 (그림판은 그대로) ----
    P(page, "__potato.settings.set('room', 'image'); __potato.state.project.activeCanvas = %s.id; __potato.emit()" % CB)
    assert P(page, "__potato.cmds().find(c => c.id === 'ai.czCompare').title") == '기본 모델과 비교하기 (자동 흰칠)'   # 모양 모델(빠르게)이 켜져 있어요
    n0 = P(page, CB + ".layers.length"); F0 = len(P(page, "F.mine"))
    P(page, "__potato.run('ai.czCompare')"); page.wait_for_selector('.dlg >> text=기본 모델과 비교하기', timeout=10000)
    assert P(page, "F.mine")[F0:] == [True] and P(page, "%s.useMine('det')" % HK) is False   # 찾는 동안에만 거꾸로 (찾기 모델은 꺼 두었으니 비교 때 내 모델)
    assert page.locator('.dlg canvas').count() == 2 and P(page, CB + ".layers.length") == n0
    page.click('.dlg-foot >> text=닫기')
    P(page, "%s.dropMine('det').then(() => %s.dropMine('segN'))" % (HK, HK)); page.wait_for_timeout(100)
    assert P(page, "__potato.settings.get('czMine')") == {} and P(page, "__potato.cmds().find(c => c.id === 'ai.czCompare').enabled()") is False
    # 사용법에 새 칸
    assert any(t == '흰칠 모델 직접 가르치기' for t, _ in P(page, "__potato.keys.help()"))
    assert not errs, errs
    br.close()
print('czlearn ok')
