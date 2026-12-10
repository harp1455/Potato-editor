# PSD 열기와 PSD로 내보내기 시험  (python3 -I tests/gap_psd.py)
# 1) 그림판(불투명도·숨김·섞는 법·돌린 레이어·클리핑·묶음) → PSD로 내보내기 → 이 시험의 파이썬 읽개로 구조 확인 (+ Pillow·ImageMagick이 있으면 그것으로도)
#    → 그 PSD를 다시 열어 레이어 수·이름·값과 합친 화소가 같은지, 되돌리기가 그림 열기처럼 되는지
# 2) 시험 안에서 손으로 만든 PSD(RLE·안 줄인 화소·유니코드 이름·묶음 속 묶음·가림막·보정 레이어·모르는 섞는 법) 열기
# 3) 16비트·CMYK·PSB·망가진 파일은 알림만 띄우고 열지 않아요  4) 내보내기 창의 단추, 보관함에만 넣을 때는 합친 그림 한 장
import base64, io, os, shutil, struct, subprocess, sys, tempfile, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')


def png_bytes(w, h, f):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


# ---- 이 시험의 PSD 읽개·쓰개 (앱 코드와 따로 짠 것) ----
def unpackbits(b, n):
    out = bytearray(); i = 0
    while len(out) < n and i < len(b):
        c = b[i]; i += 1
        if c < 128: out += b[i:i + c + 1]; i += c + 1
        elif c > 128: out += bytes([b[i]]) * (257 - c); i += 1
    assert len(out) == n, (len(out), n)
    return bytes(out)


def packbits(row):
    out = bytearray(); i = 0; n = len(row)
    while i < n:
        j = i + 1
        if j < n and row[j] == row[i]:
            while j < n and j - i < 128 and row[j] == row[i]: j += 1
            out += bytes([257 - (j - i), row[i]])
        else:
            while j < n and j - i < 128 and not (j + 1 < n and row[j] == row[j + 1]): j += 1
            out += bytes([j - i - 1]) + row[i:j]
        i = j
    return bytes(out)


def plane(d, p, ln, w, h):
    comp = struct.unpack('>H', d[p:p + 2])[0]
    if not w * h: return b''
    if comp == 0: assert ln == 2 + w * h; return d[p + 2:p + 2 + w * h]
    assert comp == 1, comp
    cnt = struct.unpack('>%dH' % h, d[p + 2:p + 2 + 2 * h]); q = p + 2 + 2 * h; rows = []
    for c in cnt: rows.append(unpackbits(d[q:q + c], w)); q += c
    assert q == p + ln, (q, p + ln)
    return b''.join(rows)


def parse_psd(d):
    assert d[:4] == b'8BPS'
    ver, nch, h, w, depth, mode = struct.unpack('>H6xHIIHH', d[4:26]); assert (ver, depth, mode) == (1, 8, 3), (ver, depth, mode)
    p = 26
    for _ in range(2): p += 4 + struct.unpack('>I', d[p:p + 4])[0]
    lm = struct.unpack('>I', d[p:p + 4])[0]; lm_end = p + 4 + lm; p += 4
    li = struct.unpack('>I', d[p:p + 4])[0]; li_end = p + 4 + li; p += 4; assert li % 2 == 0
    n = struct.unpack('>h', d[p:p + 2])[0]; p += 2; layers = []
    for _ in range(abs(n)):
        t, l, b, r, cn = struct.unpack('>iiiiH', d[p:p + 18]); p += 18; chs = []
        for _ in range(cn): chs.append(struct.unpack('>hI', d[p:p + 6])); p += 6
        assert d[p:p + 4] == b'8BIM'; key = d[p + 4:p + 8].decode(); op, clip, fl = d[p + 8], d[p + 9], d[p + 10]; x = struct.unpack('>I', d[p + 12:p + 16])[0]; p += 16; x_end = p + x
        m = struct.unpack('>I', d[p:p + 4])[0]; p += 4 + m; p += 4 + struct.unpack('>I', d[p:p + 4])[0]
        nl = d[p]; p += ((nl + 4) // 4) * 4; L = dict(name=None, rect=(l, t, r - l, b - t), opacity=op, clip=clip, flags=fl, blend=key, lsct=None, chs=chs, locked=False)
        while p < x_end:
            assert d[p:p + 4] == b'8BIM', d[p:p + 4]; k = d[p + 4:p + 8]; ln = struct.unpack('>I', d[p + 8:p + 12])[0]; body = d[p + 12:p + 12 + ln]; p += 12 + ln; assert ln % 4 == 0
            if k == b'luni': c = struct.unpack('>I', body[:4])[0]; L['name'] = body[4:4 + 2 * c].decode('utf-16-be')
            if k == b'lsct': L['lsct'] = struct.unpack('>I', body[:4])[0]
            if k == b'lspf': L['locked'] = bool(struct.unpack('>I', body[:4])[0] & 0x80000000)
        assert p == x_end; layers.append(L)
    for L in layers:
        w0, h0 = L['rect'][2], L['rect'][3]; pl = {}
        for cid, ln in L['chs']: pl[cid] = plane(d, p, ln, w0, h0) if cid != -2 else None; p += ln   # 가림막 채널은 크기가 달라서 건너뛰어요
        L['px'] = (lambda pl, w0: (lambda x, y: tuple(pl[c][y * w0 + x] for c in (0, 1, 2, -1))))(pl, w0)
    assert p <= li_end and li_end - p <= 1, (p, li_end)
    p = lm_end; assert struct.unpack('>H', d[p:p + 2])[0] == 1
    cnt = struct.unpack('>%dH' % (nch * h), d[p + 2:p + 2 + 2 * nch * h]); q = p + 2 + 2 * nch * h; pls = []
    for c in range(nch):
        rows = []
        for y in range(h): k = cnt[c * h + y]; rows.append(unpackbits(d[q:q + k], w)); q += k
        pls.append(b''.join(rows))
    assert q == len(d), (q, len(d))
    return dict(w=w, h=h, nch=nch, count=n, layers=layers, comp=lambda x, y: tuple(pl[y * w + x] for pl in pls))


# 손으로 만드는 PSD. layers(아래→위) = dict(name, rect=(l, t, w, h), px=f(x, y)→(r, g, b, a), opacity, clip, hidden, blend, rle, lsct, extra=[(key, body)], mask=(l, t, w, h, f))
def build_psd(w, h, layers, comp, depth=8, mode=3, ver=1, alpha=True):
    pas = lambda s: (lambda b: b + b'\x00' * (-len(b) % 4))(bytes([len(s)]) + s)
    blk = lambda k, body: b'8BIM' + k + struct.pack('>I', len(body)) + body
    def chan(vals, cw, ch, rle):
        rows = [bytes(vals[y * cw:(y + 1) * cw]) for y in range(ch)]
        if not rle: return struct.pack('>H', 0) + b''.join(rows)
        pk = [packbits(r) for r in rows]; return struct.pack('>H', 1) + struct.pack('>%dH' % ch, *[len(x) for x in pk]) + b''.join(pk)
    recs = b''; data = b''
    for L in layers:
        l, t, lw, lh = L.get('rect', (0, 0, 0, 0)); f = L.get('px'); chs = []
        for cid, k in ((-1, 3), (0, 0), (1, 1), (2, 2)): chs.append((cid, chan([f(x, y)[k] for y in range(lh) for x in range(lw)], lw, lh, L.get('rle', True)) if f and lw * lh else struct.pack('>H', 0)))
        mk = L.get('mask'); md = struct.pack('>I', 0)
        if mk: ml, mt, mw, mh, mf = mk; chs.append((-2, chan([mf(x, y) for y in range(mh) for x in range(mw)], mw, mh, True))); md = struct.pack('>I', 20) + struct.pack('>iiiiBB2x', mt, ml, mt + mh, ml + mw, 0, 0)
        name = L.get('name', ''); extra = md + struct.pack('>I', 0) + pas(L.get('old', name.encode('ascii', 'replace')))
        if not L.get('noluni'): extra += blk(b'luni', (lambda b: b + b'\x00' * (-len(b) % 4))(struct.pack('>I', len(name)) + name.encode('utf-16-be')))
        if L.get('lsct'): extra += blk(b'lsct', struct.pack('>I', L['lsct']))
        for k, body in L.get('extra', []): extra += blk(k, body)
        recs += struct.pack('>iiiiH', t, l, t + lh, l + lw, len(chs)) + b''.join(struct.pack('>hI', cid, len(b)) for cid, b in chs)
        recs += b'8BIM' + L.get('blend', 'norm').encode() + bytes([L.get('opacity', 255), 1 if L.get('clip') else 0, 8 | (2 if L.get('hidden') else 0), 0]) + struct.pack('>I', len(extra)) + extra
        data += b''.join(b for _, b in chs)
    info = struct.pack('>h', -len(layers) if alpha else len(layers)) + recs + data; info += b'\x00' * (len(info) % 2)
    lm = struct.pack('>I', len(info)) + info + struct.pack('>I', 0) if layers else b''
    nch = 4 if alpha else 3; pk = [[packbits(bytes(comp(x, y)[c] for x in range(w))) for y in range(h)] for c in range(nch)]
    img = struct.pack('>H', 1) + b''.join(struct.pack('>H', len(r)) for c in pk for r in c) + b''.join(r for c in pk for r in c)
    return b'8BPS' + struct.pack('>H6xHIIHH', ver, nch, h, w, depth, mode) + struct.pack('>I', 0) + struct.pack('>I', 0) + struct.pack('>I', len(lm)) + lm + img


tmp = tempfile.mkdtemp(); src = os.path.join(tmp, '바닥.png')
open(src, 'wb').write(png_bytes(200, 150, lambda x, y: (40 + x // 2, 200 - y, 120, 255)))
P = lambda page, js: page.evaluate(js)
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"
NC = "__potato.state.project.canvases.length"
HN = "__potato.store.history.items.length"
# 두 그림판을 합친 그림의 가장 큰 차이와, 많이 다른 화소 수
DIFF = """(async (a, b) => { const C = __potato.state.project.canvases, A = await __potato.image.flatten(C.find(c => c.id === a)), B = await __potato.image.flatten(C.find(c => c.id === b));
  if (A.width !== B.width || A.height !== B.height) return [999, 999];
  const x = A.getContext('2d').getImageData(0, 0, A.width, A.height).data, y = B.getContext('2d').getImageData(0, 0, A.width, A.height).data; let mx = 0, n = 0;
  for (let i = 0; i < x.length; i++) { const d = Math.abs(x[i] - y[i]); if (d > mx) mx = d; if (d > 3) n++; } return [mx, n]; })"""
PX = "(async (x, y) => { const c = %s, f = await __potato.image.flatten(c); const d = f.getContext('2d').getImageData(x, y, 1, 1).data; return [d[0], d[1], d[2], d[3]]; })" % AC
near = lambda a, b, t=3: all(abs(p - q) <= t for p, q in zip(a, b))

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True); page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(src)
    page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size === 1"); page.wait_for_timeout(300)
    toasts = lambda: ' | '.join(page.locator('.toast').all_inner_texts())
    def open_files(paths, n_more=1, cmd='file.open'):
        n0 = P(page, NC)
        with page.expect_file_chooser() as fc: P(page, "__potato.run('%s')" % cmd)
        fc.value.set_files(paths)
        if n_more: page.wait_for_function(NC + " === %d" % (n0 + n_more), timeout=20000); page.wait_for_function("!document.querySelector('.toast.busy')"); page.wait_for_timeout(250)

    # ---- 1) 그림판 만들기: 반투명 · 숨김 · 곱하기+돌리기 · 묶음(받침 + 클리핑) · 잠금 ----
    P(page, """(async () => { const I = __potato.image, c = %s;
      const pic = (w, h, draw) => { const t = document.createElement('canvas'); t.width = w; t.height = h; draw(t.getContext('2d')); return new Promise(r => t.toBlob(r, 'image/png')); };
      const fill = col => g => { g.fillStyle = col; g.fillRect(0, 0, 999, 999); };
      const add = async (name, w, h, draw, x, y, more) => Object.assign(await I.layerFromBlob(c, await pic(w, h, draw), name, { x, y, hidden: true }), more || {});
      await add('빨강 반투명', 80, 60, fill('#ff0000'), 20, 30, { opacity: 0.5 });
      await add('숨김 초록', 50, 50, fill('#00ff00'), 100, 10, { visible: false });
      await add('곱하기 ✦ 돌림', 60, 40, fill('#3060ff'), 120, 70, { blend: 'multiply', rot: 30, scale: 1.25 });
      const a = await add('받침 동그라미', 70, 50, g => { g.fillStyle = '#ffe000'; g.beginPath(); g.ellipse(35, 25, 34, 24, 0, 0, 7); g.fill(); }, 30, 90);
      const b = await add('클리핑 줄무늬', 120, 80, g => { for (let i = 0; i < 12; i++) { g.fillStyle = i %% 2 ? '#ff00ff' : '#00c0ff'; g.fillRect(i * 10, 0, 10, 80); } }, 10, 70, { clip: true, opacity: 0.9 });
      c.groups = [{ id: 'gtest', name: '묶음 가', op: 0.7 }]; a.group = b.group = 'gtest';
      await add('잠근 것', 30, 20, fill('#ffffff'), 160, 5, { locked: true, blend: 'screen', opacity: 0.35 });
      __potato.store.commit('시험 레이어'); })()""" % AC)
    A_ID = P(page, AC + ".id"); assert len(P(page, AC + ".layers")) == 7
    want = P(page, "(async () => { const f = await __potato.image.flatten(%s), d = f.getContext('2d').getImageData(0, 0, f.width, f.height).data; return btoa(String.fromCharCode(...d)); })()" % AC)
    want = base64.b64decode(want); wpx = lambda x, y: tuple(want[(y * 200 + x) * 4:(y * 200 + x) * 4 + 4])

    # PSD로 내보내기 (명령) → 내려받은 파일
    with page.expect_download() as dl: P(page, "__potato.run('file.exportPsd')")
    out = os.path.join(tmp, '다시.psd'); dl.value.save_as(out); assert dl.value.suggested_filename == '바닥.psd', dl.value.suggested_filename
    page.wait_for_selector('.toast >> text=레이어째 열려요')
    data = open(out, 'rb').read(); D = parse_psd(data)
    # 구조: 머리, 레이어 줄(묶음 끝 표시 + 묶음 머리 포함 9줄), 이름·값
    assert (D['w'], D['h'], D['nch'], D['count']) == (200, 150, 3, 9), (D['w'], D['h'], D['nch'], D['count'])
    Ls = D['layers']; names = [L['name'] for L in Ls]
    assert names == ['바닥', '빨강 반투명', '숨김 초록', '곱하기 ✦ 돌림', '</Layer group>', '받침 동그라미', '클리핑 줄무늬', '묶음 가', '잠근 것'], names
    assert [L['lsct'] for L in Ls] == [None, None, None, None, 3, None, None, 1, None]
    assert [L['blend'] for L in Ls] == ['norm', 'norm', 'norm', 'mul ', 'norm', 'norm', 'norm', 'pass', 'scrn'], [L['blend'] for L in Ls]
    assert [L['opacity'] for L in Ls] == [255, 128, 255, 255, 255, 255, 230, 179, 89], [L['opacity'] for L in Ls]
    assert [L['clip'] for L in Ls] == [0, 0, 0, 0, 0, 0, 1, 0, 0] and [bool(L['flags'] & 2) for L in Ls] == [False, False, True, False, False, False, False, False, False]
    assert [L['locked'] for L in Ls] == [False] * 8 + [True]
    assert Ls[0]['rect'] == (0, 0, 200, 150) and Ls[1]['rect'] == (20, 30, 80, 60) and Ls[2]['rect'] == (100, 10, 50, 50) and Ls[8]['rect'] == (160, 5, 30, 20), [L['rect'] for L in Ls]
    assert Ls[4]['rect'][2:] == (0, 0) and Ls[7]['rect'][2:] == (0, 0)
    r3 = Ls[3]['rect']; assert r3[2] > 75 and r3[3] > 50 and r3[0] < 120, r3   # 돌리고 키운 레이어는 그림판 자리에 맞춰 구운 크기 (원래 60×40)
    assert Ls[1]['px'](5, 5) == (255, 0, 0, 255) and Ls[2]['px'](25, 25) == (0, 255, 0, 255) and Ls[0]['px'](100, 50) == (90, 150, 120, 255)   # 화소는 불투명도를 뺀 그대로, 숨긴 것도 들어 있어요
    assert Ls[5]['px'](35, 25) == (255, 224, 0, 255) and Ls[5]['px'](0, 0)[3] == 0
    # 합친 그림 = 화면에서 합친 그대로
    for x, y in [(5, 5), (40, 50), (60, 110), (140, 90), (170, 12), (120, 30), (199, 149)]: assert near(D['comp'](x, y), wpx(x, y)[:3], 1), (x, y, D['comp'](x, y), wpx(x, y))
    print('ok 1a 내보낸 PSD 구조 (이 시험의 읽개)')
    # 다른 프로그램의 읽개로도 (있을 때만)
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(data)); assert im.format == 'PSD' and im.size == (200, 150) and im.mode == 'RGB', (im.format, im.size, im.mode)
        rgb = im.convert('RGB'); assert near(rgb.getpixel((60, 110)), wpx(60, 110)[:3], 1) and near(rgb.getpixel((140, 90)), wpx(140, 90)[:3], 1)
        pl = [(l[0], l[1], tuple(l[2])) for l in im.layers]; assert len(pl) == 9 and pl[1][2] == (20, 30, 100, 90) and pl[1][1] == 'RGBA', pl
        print('ok 1b Pillow가 읽은 것: 합친 그림 + 레이어 %d줄의 자리 (Pillow는 레이어 화소의 채널 차례를 잘못 읽어서 화소는 ImageMagick으로 봐요)' % len(pl))
    except ImportError: print('-- 1b Pillow가 없어서 건너뜀')
    if shutil.which('identify'):
        r = subprocess.run(['identify', out], capture_output=True, text=True); lines = [x for x in r.stdout.splitlines() if 'PSD' in x]
        assert r.returncode == 0 and len(lines) == 8 and '200x150' in lines[0] and '80x60+20+30' in lines[2] and '50x50+100+10' in lines[3] and '30x20+160+5' in lines[7], r.stdout + r.stderr   # 합친 그림 + 화소가 있는 레이어 7장
        from PIL import Image as _I
        lay = lambda i: _I.open(io.BytesIO(subprocess.run(['convert', '%s[%d]' % (out, i), 'png:-'], capture_output=True).stdout)).convert('RGBA')
        a = lay(2).getpixel((5, 5)); b = lay(3).getpixel((25, 25)); c0 = lay(0).convert('RGB').getpixel((60, 110)); assert a[:3] == (255, 0, 0) and b[:3] == (0, 255, 0) and near(c0, wpx(60, 110)[:3], 1), (a, b, c0)
        print('ok 1c ImageMagick이 읽은 것: 합친 그림 + 레이어 %d장 (자리·화소)' % (len(lines) - 1))
    else: print('-- 1c ImageMagick이 없어서 건너뜀')

    # 그 PSD를 다시 열기 (그림 열기 명령) → 새 그림판, 레이어·묶음·값 그대로
    h0 = P(page, HN); open_files(out)
    c = P(page, AC); B_ID = c['id']; assert B_ID != A_ID and (c['name'], c['w'], c['h']) == ('다시', 200, 150), (c['name'], c['w'], c['h'])
    L = c['layers']; assert [l['name'] for l in L] == ['바닥', '빨강 반투명', '숨김 초록', '곱하기 ✦ 돌림', '받침 동그라미', '클리핑 줄무늬', '잠근 것'], [l['name'] for l in L]
    assert [l['opacity'] for l in L] == [1, 0.5, 1, 1, 1, 0.9, 0.35], [l['opacity'] for l in L]
    assert [l['visible'] for l in L] == [True, True, False, True, True, True, True] and [l.get('blend', '') for l in L] == ['', '', '', 'multiply', '', '', 'screen']
    assert [bool(l.get('clip')) for l in L] == [False] * 5 + [True, False] and [bool(l.get('locked')) for l in L] == [False] * 6 + [True]
    assert len(c['groups']) == 1 and c['groups'][0]['name'] == '묶음 가' and c['groups'][0]['op'] == 0.7 and [l.get('group') for l in L] == [None] * 4 + [c['groups'][0]['id']] * 2 + [None], c['groups']
    assert (L[1]['x'], L[1]['y'], L[1]['scale'], L[1]['rot']) == (20, 30, 1, 0) and (L[3]['x'], L[3]['y']) == (r3[0], r3[1]) and L[3]['rot'] == 0
    assert all(m.get('hidden') for m in P(page, "__potato.state.project.media") if m['id'] in [l['mediaId'] for l in L])   # 레이어 그림은 보관함 목록에 안 보여요
    mx, n = page.evaluate(DIFF + "('%s', '%s')" % (A_ID, B_ID)); assert mx <= 6 and n <= 40, (mx, n)
    assert '레이어 7개, 묶음 1개로 열었어요' in toasts(), toasts()
    assert P(page, HN) == h0 + 1 and P(page, "__potato.store.history.items.at(-1).label") == 'PSD 열기'
    assert page.locator('.doc-tab').count() == 2 and page.locator('.layer').count() >= 7
    print('ok 1d 다시 열기: 레이어 7개·묶음 1개, 합친 화소 차이 최대 %d (3 넘게 다른 값 %d개)' % (mx, n))
    # 되돌리기·다시 하기 (그림 열기와 같아요)
    page.locator('.viewport').focus(); page.keyboard.press('Control+z'); page.wait_for_function(NC + " === 1"); assert P(page, AC + ".id") == A_ID and len(P(page, AC + ".layers")) == 7
    page.keyboard.press('Control+Shift+z'); page.wait_for_function(NC + " === 2"); assert len(P(page, "__potato.state.project.canvases[1].layers")) == 7
    mx, n = page.evaluate(DIFF + "('%s', '%s')" % (A_ID, B_ID)); assert mx <= 6, mx
    # 다시 연 것을 또 내보내도 같은 구조
    r = P(page, "(async () => { const r = await __potato.image.psd.psdOf(__potato.state.project.canvases[1]), u = new Uint8Array(await r.blob.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); })()")
    D2 = parse_psd(base64.b64decode(r)); assert [x['name'] for x in D2['layers']] == names and [x['opacity'] for x in D2['layers']] == [x['opacity'] for x in Ls] and [x['rect'] for x in D2['layers']] == [x['rect'] for x in Ls]
    print('ok 1e 되돌리기·다시 하기, 두 번째 내보내기도 같은 구조')

    # 바탕색·보정 레이어·투명한 그림판: 바탕색은 맨 아래 레이어로, 보정은 합친 그림에만, 투명하면 채널 4개(흰색에 섞어 담기)
    r = P(page, """(async () => { const st = __potato.store, I = __potato.image, c = st.newCanvas('투명', 40, 30);
      const t = document.createElement('canvas'); t.width = 20; t.height = 10; const g = t.getContext('2d'); g.fillStyle = 'rgba(0,0,255,0.5)'; g.fillRect(0, 0, 20, 10);
      await I.layerFromBlob(c, await new Promise(r => t.toBlob(r, 'image/png')), '반투명 파랑', { x: 10, y: 10, hidden: true });
      c.layers.push({ id: 'adjx', name: '보정', adjLayer: true, adj: { bright: 20 }, opacity: 1, visible: true, locked: false }); st.commit('투명 그림판');
      const b64 = async c => { const r = await I.psd.psdOf(c), u = new Uint8Array(await r.blob.arrayBuffer()); return [btoa(String.fromCharCode(...u)), r.adj]; };
      const a = await b64(c); c.bg = '#102030'; const b = await b64(c); c.bg = 'transparent'; return [a, b]; })()""")
    T = parse_psd(base64.b64decode(r[0][0])); assert (T['nch'], T['count'], r[0][1]) == (4, -1, 1) and T['layers'][0]['rect'] == (10, 10, 20, 10), (T['nch'], T['count'])
    assert near(T['layers'][0]['px'](3, 3), (0, 0, 255, 128), 1) and T['comp'](1, 1) == (255, 255, 255, 0) and T['comp'](15, 15)[3] in (127, 128) and T['comp'](15, 15)[0] > 120, (T['layers'][0]['px'](3, 3), T['comp'](15, 15))
    T = parse_psd(base64.b64decode(r[1][0])); assert (T['nch'], T['count']) == (3, 2) and [x['name'] for x in T['layers']] == ['바탕색', '반투명 파랑'] and T['layers'][0]['px'](0, 0) == (16, 32, 48, 255), [x['name'] for x in T['layers']]
    # 투명한 PSD를 다시 열어도 화소가 같아요
    tp = os.path.join(tmp, '투명.psd'); open(tp, 'wb').write(base64.b64decode(r[0][0])); open_files(tp)
    a = page.evaluate(PX + "(15, 15)"); b = page.evaluate(PX + "(2, 2)"); assert near(a, (0, 0, 255, 128), 2) and b[3] == 0, (a, b)
    print('ok 1f 투명한 그림판·바탕색·보정 레이어')

    # ---- 2) 손으로 만든 PSD ----
    W, H = 64, 48
    fx = [
        dict(name='BG', rect=(0, 0, W, H), px=lambda x, y: (200, 200, 200, 255), rle=False),   # 안 줄인 화소
        dict(name='RLE 레이어 가', old=b'RLE layer', rect=(8, 6, 30, 20), px=lambda x, y: (255, 0, 0, 255) if x < 15 else (x * 8 % 256, 255 - y * 9, 7, 255), opacity=128, blend='mul '),
        dict(name='hidden', rect=(40, 4, 10, 10), px=lambda x, y: (0, 255, 0, 255), hidden=True),
        dict(name='</Layer group>', lsct=3),
        dict(name='base', rect=(4, 30, 24, 12), px=lambda x, y: (0, 0, 255, 255)),
        dict(name='clipped', rect=(0, 28, 40, 16), px=lambda x, y: (255, 255, 0, 255), clip=True),
        dict(name='</Layer group>', lsct=3),
        dict(name='inner', rect=(44, 30, 8, 8), px=lambda x, y: (10, 20, 30, 255)),
        dict(name='안쪽 묶음', lsct=1, opacity=128, blend='pass'),
        dict(name='바깥 묶음', lsct=2, opacity=204, blend='pass'),
        dict(name='Levels 1', extra=[(b'levl', b'\x00' * 8)]),   # 화소가 없는 보정 레이어
        dict(name='masked', rect=(50, 2, 12, 12), px=lambda x, y: (255, 0, 255, 255), mask=(50, 2, 6, 12, lambda x, y: 255)),   # 가림막: 왼쪽 절반만 보여요 (밖은 0)
        dict(name='글자', rect=(30, 40, 6, 4), px=lambda x, y: (1, 2, 3, 255), extra=[(b'TySh', b'\x00' * 4)]),   # 글자 레이어인데 화소가 있음
        dict(name='lddg', rect=(56, 40, 4, 4), px=lambda x, y: (9, 9, 9, 255), blend='lddg'),   # 짝이 없는 섞는 법
        dict(name='old only', old='옛이름'.encode('utf-8'), noluni=True, rect=(60, 44, 2, 2), px=lambda x, y: (5, 5, 5, 255)),
    ]
    fp = os.path.join(tmp, '손으로 만든.psd'); open(fp, 'wb').write(build_psd(W, H, fx, lambda x, y: (200, 200, 200, 255)))
    parse_psd(open(fp, 'rb').read())   # 만든 것이 제대로인지 (같은 읽개)
    h0 = P(page, HN); open_files(fp)
    c = P(page, AC); L = c['layers']; assert (c['name'], c['w'], c['h']) == ('손으로 만든', W, H)
    assert [l['name'] for l in L] == ['BG', 'RLE 레이어 가', 'hidden', 'base', 'clipped', 'inner', 'masked', '글자', 'lddg', '옛이름'], [l['name'] for l in L]
    assert [(l['x'], l['y']) for l in L[:5]] == [(0, 0), (8, 6), (40, 4), (4, 30), (0, 28)] and L[1]['opacity'] == 0.5 and L[1]['blend'] == 'multiply' and L[2]['visible'] is False and L[4]['clip'] is True
    G = c['groups']; assert len(G) == 1 and G[0]['name'] == '바깥 묶음' and G[0]['op'] == 0.8 and [l.get('group') for l in L] == [None] * 3 + [G[0]['id']] * 3 + [None] * 4, (G, [l.get('group') for l in L])
    assert L[5]['opacity'] == 0.5 and 'blend' not in L[8]   # 안쪽 묶음의 불투명도는 레이어로, 모르는 섞는 법은 보통으로
    ms = {m['id']: m for m in P(page, "__potato.state.project.media")}; assert (ms[L[1]['mediaId']]['w'], ms[L[1]['mediaId']]['h']) == (30, 20)
    # 화소: RLE 레이어만 따로 보면 (불투명도 0.5), 클리핑은 받침 안에서만, 가림막은 왼쪽 절반만
    one = lambda i, x, y: page.evaluate("(async (id, x, y) => { const c = %s, f = await __potato.image.flatten(c, id); const d = f.getContext('2d').getImageData(x, y, 1, 1).data; return [d[0], d[1], d[2], d[3]]; })" % AC + "('%s', %d, %d)" % (L[i]['id'], x, y))
    a = one(1, 10, 8); b = one(1, 8 + 20, 6 + 10); assert near(a, (255, 0, 0, 128), 2) and near(b, (160, 165, 7, 128), 2), (a, b)
    a = one(6, 52, 5); b = one(6, 59, 5); assert near(a, (255, 0, 255, 255)) and b[3] == 0, (a, b)
    a = page.evaluate(PX + "(10, 34)"); b = page.evaluate(PX + "(34, 34)"); assert a[0] > a[2] and a[1] > a[2] and near(b, (200, 200, 200, 255)), (a, b)   # 받침 위는 노랑이 섞이고(묶음 0.8), 받침 밖은 바탕 그대로
    t = toasts(); assert '레이어 10개, 묶음 1개로 열었어요' in t and '보정 레이어 1개' in t and '건너뛰었어요' in t and "'보통'으로" in t and '바깥 묶음 하나로' in t and '가림막' in t and '그림으로 들어왔어요' in t, t
    assert P(page, HN) == h0 + 1
    print('ok 2a 손으로 만든 PSD (RLE·안 줄인 화소·묶음 속 묶음·가림막·보정 레이어)')
    # 레이어가 없는 PSD는 그림 한 장으로 (투명한 곳은 흰색에 섞여 있던 것을 되돌려요)
    fp2 = os.path.join(tmp, '한 장.psd'); open(fp2, 'wb').write(build_psd(20, 10, [], lambda x, y: (255, 128, 0, 255) if x < 10 else (0, 0, 0, 255), alpha=False)); open_files(fp2)
    c = P(page, AC); assert len(c['layers']) == 1 and c['src'] == c['layers'][0]['mediaId'] and near(page.evaluate(PX + "(3, 3)"), (255, 128, 0, 255)) and near(page.evaluate(PX + "(15, 3)"), (0, 0, 0, 255))
    assert '그림 한 장으로 열었어요' in toasts()
    print('ok 2b 레이어가 없는 PSD')

    # ---- 3) 못 여는 파일: 알림만, 그림판·기록은 그대로 ----
    n0, h0 = P(page, NC), P(page, HN)
    for nm, kw, say in [('십육.psd', dict(depth=16), '8비트로 바꿔'), ('인쇄.psd', dict(mode=4), 'RGB 색상으로 바꿔'), ('큰것.psb', dict(ver=2), 'PSD로 다시 저장'), ('가짜.psd', None, '망가져서')]:
        f = os.path.join(tmp, nm); open(f, 'wb').write(build_psd(8, 8, [], lambda x, y: (1, 2, 3, 255), **kw) if kw else b'not a psd file at all, just text')
        open_files(f, 0); page.wait_for_selector('.toast.err >> text=' + say, timeout=8000); assert "'%s'" % nm in toasts()
    assert (P(page, NC), P(page, HN)) == (n0, h0)
    print('ok 3 16비트·CMYK·PSB·망가진 파일은 알림만')

    # ---- 4) 내보내기 창의 단추, PSD 열기 명령, 여러 장, 보관함에만 넣을 때 ----
    P(page, "__potato.image.showCanvas('%s')" % A_ID); P(page, "__potato.run('file.exportDlg')"); page.wait_for_selector('.dlg >> text=레이어째 PSD로 내보내기')
    with page.expect_download() as dl: page.click('.dlg >> text=레이어째 PSD로 내보내기')
    assert dl.value.suggested_filename == '바닥.psd'; page.wait_for_function("!document.querySelector('.dlg-back')")
    o2 = os.path.join(tmp, '창.psd'); dl.value.save_as(o2); assert open(o2, 'rb').read() == data   # 같은 그림판이면 같은 파일
    n0 = P(page, NC); open_files([out, fp], 2, 'file.openPsd'); assert P(page, NC) == n0 + 2
    ids = P(page, "__potato.cmds().filter(c => /psd/i.test(c.id)).map(c => [c.id, c.menu, !!c.title])"); assert sorted(ids) == [['file.exportPsd', '파일', True], ['file.openPsd', '파일', True]], ids
    r = P(page, """(async () => { const u = Uint8Array.from(atob('%s'), c => c.charCodeAt(0)), f = new File([u], '합쳐서.psd');
      const n = __potato.state.project.canvases.length, got = await __potato.image.psd.psdTake([{ file: f, dir: '' }], true), g = got[0].file, bmp = await createImageBitmap(g);
      return [got.length, g.name, g.type, bmp.width, bmp.height, got.jobs, __potato.state.project.canvases.length - n]; })()""" % base64.b64encode(data).decode())
    assert r == [1, '합쳐서.png', 'image/png', 200, 150, 1, 0], r
    # 끌어다 놓기: 그림판 위에 놓으면 새 그림판으로, 받는 곳이 없는 자리(보관함 길)에 놓아도 이미지 작업실에서는 새 그림판으로
    DROP = """((sel, b64, name) => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), dt = new DataTransfer(); dt.items.add(new File([u], name));
      document.querySelector(sel).dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })"""
    for sel, nm in [('.viewport', '놓기.psd'), ('.menubar, header, body', '보관함 길.psd')]:
        n0 = P(page, NC); m0 = P(page, "__potato.state.project.media.filter(m => !m.hidden).length"); page.evaluate(DROP + "('%s', '%s', '%s')" % (sel, base64.b64encode(data).decode(), nm))
        page.wait_for_function(NC + " === %d" % (n0 + 1), timeout=20000); page.wait_for_function("!document.querySelector('.toast.busy')"); page.wait_for_timeout(200)
        c = P(page, AC); assert c['name'] == nm[:-4] and len(c['layers']) == 7 and len(c['groups']) == 1, (c['name'], len(c['layers']))
        assert P(page, "__potato.state.project.media.filter(m => !m.hidden).length") == m0   # 보관함 목록에는 늘지 않아요
    print('ok 4 끌어다 놓기, 내보내기 창 단추, PSD 열기 명령(여러 장), 보관함용 합친 그림')
    assert not errs, errs
    br.close()
print('gap_psd: 모두 통과')
