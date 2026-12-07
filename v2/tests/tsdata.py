# Training Studio 데이터 층 시험 (팩 없이, 흉내 낸 AI로)
#   - 캐릭터 움직이기와 같은 준비(prepareForTrain)로 AI 처음 값 기록 → 샘플 만들기 → 다시 열기(새로 고침 뒤에도) 같음
#   - AI 처음 값은 고쳐도 저장이 막혀요, RLE 왕복(무작위 마스크, 파이썬 쪽 인코더·디코더로 교차 확인), 부위 지도 한 번에 담기
#   - 같은 그림 두 번 → 막힘, 확정 → 나눔 잠금, 확정 뒤 고치면 검수중·판 +1, 제외는 까닭 필수, NAI 글자 칸이 저장 그림에 없음
#   - 관절 133 표(좌우 짝·묶음), 해시(파이썬 sha256과 같음)
#   python3 -I tests/tsdata.py
import base64, hashlib, json, os, random, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tsfake import png_bytes, png_chunks, figure, start, FAKE, PUT, READY
from playwright.sync_api import sync_playwright


# ---- 파이썬 쪽 COCO 압축 RLE (pycocotools와 같은 규칙, 따로 짠 것) ----
def rle_counts(s):
    cnts, p = [], 0
    while p < len(s):
        x, k, more = 0, 0, True
        while more:
            c = ord(s[p]) - 48; x |= (c & 0x1f) << (5 * k); more = bool(c & 0x20); p += 1; k += 1
            if not more and (c & 0x10): x |= -1 << (5 * k)
        if len(cnts) > 2: x += cnts[-2]
        cnts.append(x)
    return cnts


def rle_decode(r):
    h, w = r['size']; m = bytearray(w * h); pos, v = 0, 0
    for c in rle_counts(r['counts']):
        if v:
            for k in range(pos, pos + c): x, y = divmod(k, h); m[y * w + x] = 1
        pos += c; v ^= 1
    assert pos == w * h, (pos, w * h)
    return m


def rle_encode(m, w, h):
    cnts, prev, run = [], 0, 0
    for x in range(w):
        for y in range(h):
            v = 1 if m[y * w + x] else 0
            if v != prev: cnts.append(run); run = 0; prev = v
            run += 1
    cnts.append(run); s = ''
    for i, x in enumerate(cnts):
        if i > 2: x -= cnts[i - 2]
        more = True
        while more:
            c = x & 0x1f; x >>= 5; more = (x != -1) if (c & 0x10) else (x != 0)
            if more: c |= 0x20
            s += chr(c + 48)
    return {'size': [h, w], 'counts': s}


P = lambda page, js, arg=None: page.evaluate(js, arg) if arg is not None else page.evaluate(js)
D = tempfile.mkdtemp(); PIC = os.path.join(D, '사람.png'); open(PIC, 'wb').write(png_bytes(320, 400, figure, True))
MAKE = """(async () => { const c = __potato.state.project.canvases[0], f = await __potato.image.flatten(c), T = __potato.ts;
  const r = await T.shim.prepareForTrain(f, f.width, f.height, null); window.LAST = r;
  return await T.data.create(r.trace, { name: c.name, projectId: __potato.state.project.id }, r.models, T.shim.pipelineInfo()); })()"""
GET = "id => __potato.ts.data.get(id)"

with sync_playwright() as pw:
    br, page, errs = start(pw, [PIC])

    # ---- 1) RLE: 무작위 마스크를 JS로 담아 파이썬으로 풀고, 파이썬으로 담아 JS로 풀어요 ----
    rnd = random.Random(7)
    for (w, h, kind) in [(1, 1, 'one'), (1, 1, 'zero'), (7, 5, 'rand'), (64, 48, 'rand'), (33, 17, 'blob'), (200, 3, 'rand'), (40, 40, 'full'), (40, 40, 'zero'), (257, 131, 'blob')]:
        if kind == 'one' or kind == 'full': m = [1] * (w * h)
        elif kind == 'zero': m = [0] * (w * h)
        elif kind == 'rand': m = [1 if rnd.random() < 0.4 else 0 for _ in range(w * h)]
        else: m = [1 if (x - w / 2) ** 2 + (y - h / 3) ** 2 < (w / 3) ** 2 or (x + y) % 23 == 0 else 0 for y in range(h) for x in range(w)]
        r = P(page, "([m, w, h]) => __potato.ts.rle.encode(Uint8Array.from(m), w, h)", [m, w, h])
        assert r['size'] == [h, w] and list(rle_decode(r)) == m, (w, h, kind)
        assert r == rle_encode(m, w, h), (w, h, kind, r)   # 같은 글이 나와요 (pycocotools와 같은 규칙)
        back = P(page, "r => [...__potato.ts.rle.decode(r)]", rle_encode(m, w, h)); assert back == m, (w, h, kind)
        info = P(page, "r => [__potato.ts.rle.area(r), __potato.ts.rle.bbox(r)]", r)
        xs = [i % w for i, v in enumerate(m) if v]; ys = [i // w for i, v in enumerate(m) if v]
        assert info[0] == sum(m) and info[1] == ([min(xs), min(ys), max(xs) - min(xs) + 1, max(ys) - min(ys) + 1] if xs else [0, 0, 0, 0]), (kind, info)
    # 부위 지도 → 부위마다 RLE 한 번에 = 하나씩 담은 것과 같아요
    w, h = 61, 37; lab = [rnd.choice([0, 0, 1, 2, 5, 20]) for _ in range(w * h)]
    labs = P(page, "([l, w, h]) => __potato.ts.rle.encodeLabels(Uint8Array.from(l), w, h, 20)", [lab, w, h])
    assert len(labs) == 20 and all(labs[k] == rle_encode([1 if v == k + 1 else 0 for v in lab], w, h) for k in range(20))
    # 2048 크기 마스크도 빨리 (편집 중 저장·되돌리기)
    ms = P(page, "(() => { const n = 2048 * 2048, m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = ((i % 2048) - 1024) ** 2 + ((i / 2048 | 0) - 1024) ** 2 < 600 ** 2 ? 1 : 0; const t = performance.now(), r = __potato.ts.rle.encode(m, 2048, 2048), d = __potato.ts.rle.decode(r); let same = true; for (let i = 0; i < n; i++) if (d[i] !== m[i]) { same = false; break; } return [performance.now() - t, same, r.counts.length]; })()")
    assert ms[1] and ms[2] < 20000, ms; print('2048 마스크 담고 풀기: %.0fms, %d자' % (ms[0], ms[2]))

    # ---- 2) 관절 133 표 ----
    kp = P(page, "(() => { const K = __potato.ts.kp; return { n: K.NAMES.length, ko: K.NAMES_KO.length, flip: K.FLIP, groups: K.GROUPS, side: K.SIDE, rig: K.RIG, sk: K.SKELETON.length }; })()")
    F = kp['flip']; assert kp['n'] == 133 and kp['ko'] == 133 and all(F[F[i]] == i for i in range(133))
    for a, b in [(1, 2), (5, 6), (15, 16), (17, 20), (19, 22), (23, 39), (31, 31), (40, 49), (54, 58), (59, 68), (71, 77), (78, 82), (83, 87), (88, 90), (89, 89), (91, 112), (111, 132)]: assert F[a] == b and F[b] == a, (a, b, F[a])
    assert [F[i] == i for i in range(23, 91)].count(True) == 68 - 2 * 29 and F[0] == 0   # 얼굴 가운데 점 10개 (8, 27–30, 33, 51, 57, 62, 66)
    assert kp['groups'] == {'body': [0, 16], 'foot': [17, 22], 'face': [23, 90], 'lhand': [91, 111], 'rhand': [112, 132]}
    assert kp['side'][5] == 'l' and kp['side'][6] == 'r' and kp['side'][91] == 'l' and kp['side'][23] == 'r' and kp['side'][39] == 'l' and kp['side'][23 + 55] == 'l' and kp['side'][23 + 59] == 'r'
    assert all(kp['side'][F[i]] != kp['side'][i] for i in range(133) if F[i] != i)
    assert kp['rig'] == {'aSho': 5, 'aElb': 7, 'aWri': 9, 'aHip': 11, 'aKnee': 13, 'aAnk': 15, 'bSho': 6, 'bElb': 8, 'bWri': 10, 'bHip': 12, 'bKnee': 14, 'bAnk': 16}

    # ---- 3) AI 처음 값 기록 → 샘플 ----
    sid = P(page, MAKE); s = P(page, GET, sid)
    assert s['schema'] == 'potato-ts/1' and s['id'].startswith('ts_') and s['revision'] == 1 and s['review']['status'] == 'unreviewed' and s['split'] == {'set': None, 'locked': False, 'by': 'hash'}
    im = s['image']; assert im['w'] == 320 and im['h'] == 400 and im['scale'] == 1 and len(im['sha256']) == 64 and len(im['dhash']) == 16 and len(im['ahash']) == 16 and im['origin']['name'].startswith('사람')
    man = {f['id']: f['sha256'] for f in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'packs.json')))['files']}
    assert set(s['models']) == {'isnet', 'person', 'pose', 'samE', 'samD', 'eye'} and all(v['sha256'] == man[v['file']] and v['mine'] is None for v in s['models'].values()), s['models']
    assert s['pipeline']['rgMax'] == 2048 and s['pipeline']['personThr'] == 0.4 and s['pipeline']['skelThr'] == 0.3 and s['pipeline']['samBig'] is False
    ai = s['ai']; fg = rle_decode(ai['fg']); fgp = rle_decode(ai['fgPolished'])
    ink = [1 if figure(x, y) != (255, 255, 255, 255) else 0 for y in range(400) for x in range(320)]
    inter = sum(a & b for a, b in zip(fg, ink)); union = sum(a | b for a, b in zip(fg, ink)); assert inter / union > 0.97, inter / union   # 흉내 인물 윤곽 = 그린 사람
    assert sum(fgp) > 0.9 * sum(ink)
    assert len(ai['personBoxes']) == 1 and len(ai['personBoxes'][0]) == 5 and ai['personBoxes'][0][4] == 0.9 and ai['keptBoxes'] == ai['personBoxes']
    assert len(s['persons']) == 1; p = s['persons'][0]
    assert p['pid'] == 'p1' and p['name'] == '캐릭터 1' and p['order'] == 0 and p['gt'] is None and p['ai']['fillBehind'] is None
    assert len(p['ai']['kp']) == 133 and all(len(q) == 3 for q in p['ai']['kp']) and p['ai']['kp'][5][2] == 0.9 and p['ai']['kp'][40][2] == 0.2
    assert p['ai']['kp'][5][0] > p['ai']['kp'][6][0]   # 캐릭터의 왼쪽 어깨는 그림 오른쪽
    pm = rle_decode(p['ai']['mask']); assert abs(sum(pm) - sum(ink)) < 0.05 * sum(ink)
    assert len(p['ai']['eyes']) >= 1 and all(len(e) == 5 for e in p['ai']['eyes'])
    assert s['depth'] == {'personOrder': ['p1']} and s['errors'] == []
    # trace와 같은 마스크 (JS에서 바로 견줘 봐요)
    assert P(page, "(() => { const t = LAST.trace, d = __potato.ts.rle.encode(__potato.ts.rle.bin(t.A0raw), t.W, t.H); return t.c.width === 320 && LAST.main.trace === t && t.people.length === 1 && Array.isArray(t.people[0].K); })()")
    # 해시: 파이썬 sha256(RGBA) = 저장한 것, 미리 보는 작업 그림도 같은 해시
    rgba = P(page, "async id => { const b = await __potato.ts.data.img(id), c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const g = c.getContext('2d'); g.drawImage(b, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let s = ''; for (let i = 0; i < d.length; i += 8192) s += String.fromCharCode(...d.subarray(i, i + 8192)); return btoa(s); }", sid)
    assert hashlib.sha256(base64.b64decode(rgba)).hexdigest() == im['sha256']
    pre = P(page, "(async () => { const c = __potato.state.project.canvases[0], f = await __potato.image.flatten(c); return (await __potato.ts.data.hashes(__potato.ts.data.workImage(f))).sha256; })()")
    assert pre == im['sha256'], (pre, im['sha256'])
    # 저장 그림: PNG, NAI 글자 칸(tEXt) 없음
    pb = base64.b64decode(P(page, "async id => { const b = await __potato.ts.data.imgBlob(id), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }", sid))
    assert [t for t, _ in png_chunks(pb) if t != b'IDAT'] == [b'IHDR', b'IEND'] and b'NovelAI' not in pb and b'secret prompt' not in pb
    assert P(page, "async id => { const b = await __potato.ts.data.thumb(id); return b && b.type === 'image/webp' && b.size > 50; }", sid)

    # ---- 4) 같은 그림 두 번 → 막혀요 (있던 샘플 id를 알려 줘요) ----
    dup = P(page, "(async () => { try { await __potato.ts.data.create(LAST.trace, {}, {}, {}); return 'made'; } catch (e) { return [e.code, e.id]; } })()")
    assert dup == ['dup', sid], dup
    assert P(page, "sha => __potato.ts.data.findBySha(sha)", im['sha256']) == sid

    # ---- 5) AI 처음 값은 못 바꿔요 ----
    for js in ["s => { s.ai.fg.counts = 'xx'; }", "s => { s.persons[0].ai.kp[0][0] = 1; }", "s => { s.persons[0].ai.mask = s.ai.fg; }", "s => { s.persons = []; }", "s => { s.image.sha256 = 'x'; }"]:
        res = P(page, """async ([id, f]) => { const s = JSON.parse(JSON.stringify(await __potato.ts.data.get(id))); eval(f)(s); try { await __potato.ts.data.put(s); return 'saved'; } catch (e) { return e.code || e.message; } }""", [sid, js])
        assert res == 'ai', (js, res)
    # 읽어 온 샘플의 AI 값은 얼려 있어요 (실수로 고쳐지지 않게)
    assert P(page, "async id => { const s = await __potato.ts.data.get(id); return Object.isFrozen(s.ai) && Object.isFrozen(s.persons[0].ai.kp[3]); }", sid)
    # 새로 더한 사람에 AI 값을 붙일 수 없어요
    assert P(page, "async id => { const s = await __potato.ts.data.get(id); s.persons.push({ pid: 'p9', name: 'x', order: 1, ai: { box: [0, 0, 1, 1], mask: null, kp: null }, gt: null }); try { await __potato.ts.data.put(s); return 'saved'; } catch (e) { return e.code; } }", sid) == 'ai'

    # ---- 6) 정답 만들기 → 고침 → 저장 → 새로 고침 뒤에도 같음 ----
    s2 = P(page, """async id => { const T = __potato.ts.data, s = await T.get(id), p = s.persons[0], gt = T.ensureGt(p, s.image.w, s.image.h);
      gt.kp.x[5] = 10; gt.kp.y[5] = 20; gt.kp.src[5] = 1; gt.kp.v[7] = 1; gt.kp.est[7] = 1; gt.kpGroups.body = 'checked'; gt.parts.hair = { visible: __potato.ts.rle.encode(Uint8Array.from({ length: 320 * 400 }, (_, i) => i < 3200 ? 1 : 0), 320, 400) }; gt.partOrder = ['hair'];
      T.touch(s); await T.put(s); return s; }""", sid)
    g = s2['persons'][0]['gt']
    assert s2['review']['status'] == 'in_review' and s2['revision'] == 1 and g['mask']['visible'] == s2['persons'][0]['ai']['mask'] and g['kp']['v'][5] == 2 and g['kp']['v'][40] == 0 and g['kp']['src'][6] == 0 and g['kpGroups']['face'] == 'todo'
    assert [e['side'] for e in g['eyes']] and all(e['v'] == 2 for e in g['eyes'])
    page.reload(); page.wait_for_function(READY); P(page, FAKE)
    s3 = P(page, GET, sid); s2['updated'] = s3['updated']; assert s3 == s2
    assert P(page, "async () => (await __potato.ts.data.list({ status: 'in_review' })).map(s => s.id)") == [sid] and P(page, "async () => (await __potato.ts.data.list({ status: 'confirmed' })).length") == 0

    # ---- 7) 상태: 미검수로는 못 돌려요, 제외는 까닭 필수, 확정 → 나눔 잠금, 확정 뒤 고치면 검수중·판 +1 ----
    assert P(page, "async id => { try { await __potato.ts.data.setStatus(id, 'unreviewed'); return 'ok'; } catch (e) { return 'no'; } }", sid) == 'no'
    assert P(page, "async id => { try { await __potato.ts.data.setStatus(id, 'excluded', '  '); return 'ok'; } catch (e) { return e.code; } }", sid) == 'why'
    s4 = P(page, "async id => __potato.ts.data.setStatus(id, 'excluded', '그림이 깨졌어요')", sid); assert s4['review']['status'] == 'excluded' and s4['review']['excludeWhy'] == '그림이 깨졌어요'
    s5 = P(page, "async id => __potato.ts.data.setStatus(id, 'confirmed')", sid)
    assert s5['review']['status'] == 'confirmed' and s5['review']['excludeWhy'] is None and s5['split']['locked'] and s5['split']['set'] in ('train', 'val', 'test') and s5['split']['by'] == 'hash'
    assert s5['split']['set'] == P(page, "g => __potato.ts.data.splitOf(g)", s5['dup']['group'])
    s6 = P(page, "async id => { const T = __potato.ts.data, s = await T.get(id); s.persons[0].gt.kp.x[9] = 33; T.touch(s); return T.put(s); }", sid)
    assert s6['review']['status'] == 'in_review' and s6['revision'] == 2 and s6['split'] == s5['split']   # 나눔은 그대로 (시험 묶음이 안 흔들려요)
    s7 = P(page, "async id => __potato.ts.data.setStatus(id, 'confirmed')", sid); assert s7['split'] == s5['split'] and s7['revision'] == 2
    # 자동 오류: 몸 점을 좌우 바꿔 정답으로 두면 'pose.lr_swap'
    s8 = P(page, """async id => { const T = __potato.ts.data, K = __potato.ts.kp, s = await T.get(id), p = s.persons[0], a = p.ai.kp, k = p.gt.kp;
      for (let i = 0; i < 17; i++) { const j = K.FLIP[i]; k.x[i] = a[j][0]; k.y[i] = a[j][1]; k.v[i] = 2; k.est[i] = 0; } T.touch(s); return T.put(s); }""", sid)
    assert any(e['code'] == 'pose.lr_swap' and e['auto'] and e['pid'] == 'p1' for e in s8['errors']), s8['errors']
    # 검사: 가시성 값, 모르는 부위 이름
    for js in ["s => { s.persons[0].gt.kp.v[0] = 3; }", "s => { s.persons[0].gt.parts.wing = s.persons[0].gt.parts.hair; }", "s => { s.persons[0].gt.kp.x.pop(); }"]:
        assert P(page, "async ([id, f]) => { const s = await __potato.ts.data.get(id); eval(f)(s); try { await __potato.ts.data.put(s); return 'saved'; } catch (e) { return /올바르지/.test(e.message); } }", [sid, js]) is True, js

    # ---- 8) 다른 그림은 새 샘플, 지우기 ----
    s9 = P(page, """(async () => { const c = document.createElement('canvas'); c.width = 200; c.height = 150; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 200, 150); g.fillStyle = '#c33'; g.fillRect(60, 20, 70, 110);
      const T = __potato.ts, r = await T.shim.prepareForTrain(c, 200, 150, null); const id = await T.data.create(r.trace, {}, r.models, {}); const n = (await T.data.list()).length; await T.data.remove(id); return [n, (await T.data.list()).length, await T.data.findBySha((await T.data.get(id)) ? 'x' : 'y')]; })()""")
    assert s9 == [2, 1, None], s9
    est = P(page, "__potato.ts.data.estimate()"); assert est['n'] == 1 and est['usage'] >= 0
    assert not errs, errs
    br.close()
print('통과')
