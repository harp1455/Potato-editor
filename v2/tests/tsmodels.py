# 내 리깅 모델 시험 (팩 없이, 흉내 낸 AI 일꾼으로)
#   - 넣기 판정: 자리마다(사람·눈·사람별 찾기·관절·인물 윤곽·인물별 나누기·윤곽 디코더) 맞는 모델은 들어가고, 틀린 모델은 우리말 까닭과 함께 막혀요
#   - 판: 자리마다 3판까지(오래된 판 파일은 지워요), 이전 판으로, 판 고르기, 기본/내 모델, 판 지우기 — 바꿀 때마다 올려 둔 모델을 내려놓아요
#   - modelSource: 내 모델 바이트를 올리고(mine), 학습 샘플에 판·지문을 적고(about), 못 올리면 '내 리깅 모델(…)' 문구(label). 흰칠 자리는 그대로
#   - 모델팩(.potatomodel): 모두 맞아야 한 번에, 하나라도 틀리면 아무것도 안 바뀜, 팩 넣기 전으로, 모델팩 만들기 → 다시 읽기
#   - 설정 > AI 팩 > 내 리깅 모델 칸 (기본/내 모델, 이전 판으로, 넣기, 모델팩 넣기)
#   python3 -I tests/tsmodels.py
import base64, json, os, sys, tempfile, zipfile, io
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tsfake import png_bytes, PAGE
from playwright.sync_api import sync_playwright

P = lambda page, js, arg=None: page.evaluate(js, arg) if arg is not None else page.evaluate(js)
def varint(n):
    o = b''
    while True:
        b = n & 127; n >>= 7; o += bytes([b | (128 if n else 0)])
        if not n: return o
ld = lambda f, b: varint(f * 8 + 2) + varint(len(b)) + b
# 흉내 ONNX: 머리(그래프·opset)와 metadata_props만. producer(FAKE:종류)대로 흉내 일꾼이 살펴보기 결과를 돌려줘요
def onnx(kind, meta=(), pad=0):
    return b'\x08\x09' + ld(2, ('FAKE:' + kind).encode()) + ld(7, b'\x0a\x01x' * (50 + pad)) + ld(8, b'\x08\x14') + b''.join(ld(14, ld(1, k.encode()) + ld(2, v.encode())) for k, v in meta)
A = 40 * 52 + 20 * 26 + 10 * 13
FAKE = """(() => { window.L = []; window.PR = []; window.BROKEN = new Set(); __potato.ai.aiFake(async m => {
    if (m.t === 'init') return { ep: 'wasm', threads: 1 };
    if (m.t === 'load') { const k = (new TextDecoder().decode(new Uint8Array(m.bytes).subarray(0, 40)).match(/FAKE:(\\w+)/) || [])[1]; L.push([m.key, m.bytes.byteLength]); if (k === 'broken') throw new Error('Failed to create session: bad node'); return { ep: 'wasm' }; }
    if (m.t === 'probe') { const k = (new TextDecoder().decode(m.bytes).match(/FAKE:(\\w+)/) || [])[1], A = %d; PR.push([k, m.sizes]);
      if (k === 'fixed') throw new Error('Got invalid dimensions for input: images for the following indices index: 3 Got: 416 Expected: 640');
      if (k === 'badname') throw new Error("input name 'image_embeddings' not found");
      const O = { yolo1: [['images'], [['output0', [1, 5, A]]]], yolo2: [['images'], [['output0', [1, 6, A]]]], e2e: [['images'], [['output0', [1, 300, 6]]]], nms: [['images'], [['output0', [1, 300, 5]]]],
        x: [['x'], [['y', [1, 5, A]]]], pose: [['input'], [['simcc_x', [1, 133, 576]], ['simcc_y', [1, 133, 768]]]], pose17: [['input'], [['simcc_x', [1, 17, 576]], ['simcc_y', [1, 17, 768]]]],
        isnet: [['img'], [['mask', [1, 1, 1024, 1024]]]], isnet512: [['img'], [['mask', [1, 1, 512, 512]]]], people: [['image'], [['scores', [1, 100]], ['boxes', [1, 100, 4]], ['kernels', [1, 100, 169]], ['mask_feat', [1, 8, 80, 80]]]],
        samD: [['image_embeddings', 'point_coords', 'point_labels', 'mask_input', 'has_mask_input', 'orig_im_size'], [['masks', [1, 4, 512, 768]], ['iou_predictions', [1, 4]], ['low_res_masks', [1, 4, 256, 256]]]],
        samD1: [['image_embeddings', 'point_coords', 'point_labels', 'mask_input', 'has_mask_input', 'orig_im_size'], [['masks', [1, 1, 512, 768]], ['iou_predictions', [1, 1]]]] }[k];
      if (!O) throw new Error('흉내 못 냄 ' + k);
      return { inputs: O[0], outputs: O[1].map(o => o[0]), runs: [O[1].map(([name, dims]) => ({ name, dims }))] }; }
    throw new Error('흉내 못 냄 ' + m.t); }); })()""" % A
PUT = "(async ids => { const P = __potato.packs; for (const f of P.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(%s)"
M = "__potato.ts.models"
NP = ('names', "{0: 'person'}")
def judge(page, b, slot):
    return P(page, "async ([b, s]) => { const u8 = Uint8Array.from(atob(b), c => c.charCodeAt(0)); try { const r = await %s.judgeRig(u8, s); return 'ok:' + r.slot; } catch (e) { return e.message; } }" % M, [base64.b64encode(b).decode(), slot])
def add(page, b, slot, name):
    return P(page, "async ([b, s, n]) => { const u8 = Uint8Array.from(atob(b), c => c.charCodeAt(0)); return __potato.ts.rigui.addRig(s, new File([u8], n)); }", [base64.b64encode(b).decode(), slot, name])
def pack(files, manifest):
    bio = io.BytesIO(); z = zipfile.ZipFile(bio, 'w', zipfile.ZIP_STORED); z.writestr('manifest.json', json.dumps(manifest, ensure_ascii=False))
    for n, b in files.items(): z.writestr(n, b)
    z.close(); return bio.getvalue()
def import_pack(page, b, name='내-리깅-모델.potatomodel'):
    return P(page, "async ([b, n]) => { const u8 = Uint8Array.from(atob(b), c => c.charCodeAt(0)); return __potato.ts.rigui.importPackFile(new File([u8], n)); }", [base64.b64encode(b).decode(), name])
def wait_toast(page, text, ms=8000): page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)
D = tempfile.mkdtemp(); PIC = os.path.join(D, 'a.png'); open(PIC, 'wb').write(png_bytes(32, 32, lambda x, y: (255, 255, 255, 255)))

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    page.wait_for_function("__potato.ai && __potato.packs && __potato.ts && __potato.ts.models && __potato.ts.rigui && __potato.ai.aiHooks.rig")
    P(page, PUT % "['czWasm', 'czM_person', 'czM_eye', 'czM_pose', 'czM_samE', 'czM_samD', 'czM_detP', 'czM_detH', 'czM_detN', 'czM_isnet', 'czM_people', 'czM_deep', 'czM_deepn']"); P(page, FAKE)

    # ---- 1) 판정: 맞는 모델 ----
    ok = {'person': onnx('yolo1', [NP, ('potato_slot', 'person'), ('dataset_hash', 'ab' * 32), ('license', 'MIT (deepghs) · 학습 도구 Ultralytics AGPL-3.0')]), 'eye': onnx('yolo1', [('names', "{0: 'eye'}")]),
          'detP': onnx('yolo1', [NP]), 'detH': onnx('e2e', [('names', "{0: 'head'}")]), 'detN': onnx('yolo1'), 'pose': onnx('pose', [('potato_slot', 'pose')]),
          'isnet': onnx('isnet'), 'people': onnx('people'), 'samD': onnx('samD')}
    for slot, b in ok.items(): assert judge(page, b, slot) == 'ok:' + slot, (slot, judge(page, b, slot))
    # 관절·인물별·디코더는 입력 이름대로 넣어 돌려 봐요 (첫 입력에 빈 그림이 아니라)
    pr = dict((k, v) for k, v in P(page, "PR"))
    assert pr['pose'] == [{'input': {'dims': [1, 3, 384, 288]}}] and pr['people'] == [{'image': {'dims': [1, 3, 640, 640]}}] and set(pr['samD'][0]) == {'image_embeddings', 'point_coords', 'point_labels', 'mask_input', 'has_mask_input', 'orig_im_size'}
    assert pr['yolo1'] == [[1, 3, 320, 416]] and pr['isnet'] == [[1, 3, 1024, 1024]]
    # ---- 2) 판정: 틀린 모델 → 우리말 까닭 ----
    bad = [(b'not onnx at all', 'person', 'ONNX 모델 파일(.onnx)이 아니에요'), (onnx('yolo1', [('potato_slot', 'eye')]), 'person', "'눈 찾기' 자리용이에요"),
           (onnx('fixed'), 'person', '그림 크기가 고정된 모델'), (onnx('nms'), 'person', 'NMS를 넣었거나'), (onnx('yolo2'), 'eye', '종류가 1가지(eye)여야'),
           (onnx('yolo1', [('names', "{0: 'face'}")]), 'eye', '이름표가 달라요 (face)'), (onnx('x'), 'detP', '입력 이름이 images가 아니에요'), (onnx('e2e'), 'person', 'NMS를 넣었거나'),
           (onnx('pose17'), 'pose', 'simcc_x 1×133×576'), (onnx('yolo1'), 'pose', '입력 이름이 input이 아니에요'), (onnx('isnet512'), 'isnet', '1×1×1024×1024'),
           (onnx('isnet'), 'people', '입력 이름이 image가 아니에요'), (onnx('samD1'), 'samD', '후보 4개'), (onnx('badname'), 'samD', '입력 이름이 기본 모델과 달라요')]
    for b, slot, want in bad:
        got = judge(page, b, slot); assert want in got, (slot, want, got)

    # ---- 3) 넣기·판·켜고 끄기 ----
    assert add(page, ok['person'], 'person', '내-사람찾기.onnx'); wait_toast(page, "사람 찾기 (캐릭터 움직이기) 자리의 1판으로")
    wait_toast(page, '혼자 쓰는 모델이에요')   # AGPL·OpenRAIL 바탕이면 알려요
    st = P(page, M + ".slotState('person')"); assert st['on'] and st['cur'] == 1 and st['hist'][0]['meta']['dataset_hash'] == 'ab' * 32 and len(st['hist'][0]['sha256']) == 64
    P(page, "L.length = 0"); P(page, "__potato.ai.aiLoad('person')"); assert P(page, "L") == [['person', len(ok['person'])]], P(page, "L")   # 내 모델 바이트를 올려요
    ab = P(page, "__potato.ai.modelSource.about('person')"); assert ab['group'] == 'rig' and ab['ver'] == 1 and ab['sha256'] == st['hist'][0]['sha256'] and ab['datasetHash'] == 'ab' * 32
    assert P(page, "__potato.ts.shim.modelPrints().person.mine.ver") == 1 and P(page, "__potato.ts.shim.modelPrints().pose.mine") is None   # 학습 샘플의 '어떤 모델' 기록
    vers = [onnx('yolo1', [NP], pad=k) for k in (1, 2, 3)]
    for k, b in enumerate(vers): assert add(page, b, 'person', f'v{k + 2}.onnx')
    st = P(page, M + ".slotState('person')"); assert [v['ver'] for v in st['hist']] == [2, 3, 4] and st['cur'] == 4, st   # 3판만 기억해요
    keys = P(page, "__potato.store.idb.keys('blobs')"); assert sorted(k for k in keys if k.startswith('mymodel:person:')) == ['mymodel:person:2', 'mymodel:person:3', 'mymodel:person:4'], keys
    P(page, "L.length = 0"); P(page, "__potato.ai.aiLoad('person')"); assert P(page, "L") == [['person', len(vers[2])]]
    assert P(page, M + ".rollback('person')") and P(page, M + ".slotState('person').cur") == 3
    P(page, "L.length = 0"); P(page, "__potato.ai.aiLoad('person')"); assert P(page, "L") == [['person', len(vers[1])]], P(page, "L")   # 판을 바꾸면 내려놓았다가 다시 올려요
    assert P(page, M + ".setOn('person', false)"); P(page, "L.length = 0"); P(page, "__potato.ai.aiLoad('person')"); assert P(page, "L") == [['person', 8]]   # 기본 모델 (흉내 일꾼은 8바이트)
    assert P(page, "__potato.ai.modelSource.about('person')") is None
    assert P(page, M + ".useVersion('person', 4)") and P(page, M + ".slotState('person').on") is True
    # 견주기 동안만 기본/내 모델을 억지로 골라요
    r = P(page, "(async () => { const M = %s; const a = await M.withVariant('person', 'base', () => M.useMine('person')), b = await M.withVariant('person', 'mine', () => M.useMine('person')); return [a, b, M.useMine('person')]; })()" % M); assert r == [False, True, True], r
    # 판 지우기: 지금 판을 지우면 남은 판 중 나중 것
    P(page, M + ".dropVersion('person', 4)"); st = P(page, M + ".slotState('person')"); assert st['cur'] == 3 and [v['ver'] for v in st['hist']] == [2, 3]
    # 못 올리는 내 모델 → '내 리깅 모델(…)' 문구 (팩은 지우지 않아요)
    assert add(page, onnx('broken'), 'eye', 'broken.onnx') is False and P(page, M + ".slotState('eye')") is None   # 판정에서 막혀요 (돌려 보지 못함)
    P(page, "(async () => { const b = new Uint8Array([%s]); const r = { slot: 'eye', meta: {} }; await %s.addVersion('eye', 'broken.onnx', b, r); })()" % (','.join(map(str, onnx('broken'))), M))
    e = P(page, "__potato.ai.aiLoad('eye').then(() => 'loaded', e => e.message)"); assert e.startswith('내 리깅 모델(눈 찾기)을 불러오지 못했어요.') and '설정 > AI 팩 > 내 리깅 모델에서' in e, e
    P(page, M + ".dropSlot('eye')"); assert P(page, M + ".slotState('eye')") is None and not any(k.startswith('mymodel:eye:') for k in P(page, "__potato.store.idb.keys('blobs')"))
    # 윤곽 모델이 '정밀하게'(SAM 2.1)면 디코더는 바꿔 끼우지 않아요
    assert add(page, ok['samD'], 'samD', 'dec.onnx') and P(page, M + ".useMine('samD')") is True
    P(page, "__potato.settings.set('samModel', 'big')"); assert P(page, M + ".useMine('samD')") is False and P(page, "__potato.ai.modelSource.mine('samD')") is None
    P(page, "__potato.settings.set('samModel', 'fast')"); P(page, M + ".dropSlot('samD')")
    # 흰칠 자리(내 흰칠 모델)는 예전 그대로 함께 돌아요
    P(page, "__potato.settings.set('czMine', { det: { name: 'cz.onnx', size: 9, at: 1, on: true } }); __potato.store.idb.put('blobs', 'czmine:det', new Blob([new Uint8Array(9)]))")
    assert P(page, "__potato.ai.modelSource.about('deep')")['group'] == 'censor' and P(page, "__potato.ai.modelSource.about('person')")['group'] == 'rig'
    assert P(page, "__potato.ai.modelSource.label('deep').where") == '내 흰칠 모델' and P(page, "__potato.ai.modelSource.label('person').what") == '내 리깅 모델(사람 찾기 (캐릭터 움직이기))'
    P(page, "__potato.settings.set('czMine', {})")

    # ---- 4) 모델팩: 모두 맞아야 한 번에, 팩 넣기 전으로, 만들기 ----
    before = P(page, M + ".all()")
    good = pack({'person.onnx': onnx('yolo1', [NP], pad=9), 'pose.onnx': ok['pose'], 'eye.onnx': ok['eye']}, {'format': 'potato-modelpack/1', 'slots': {'person': 'person.onnx', 'pose': 'pose.onnx', 'eye': 'eye.onnx'}, 'dataset_hash': 'cd' * 32, 'license': 'eye: OpenRAIL'})
    badp = pack({'person.onnx': onnx('yolo1', [NP], pad=9), 'pose.onnx': onnx('pose17')}, {'format': 'potato-modelpack/1', 'slots': {'person': 'person.onnx', 'pose': 'pose.onnx'}})
    assert import_pack(page, badp) is False; wait_toast(page, '모델팩을 넣지 못했어요. 아무것도 바꾸지 않았어요. 관절 점 찾기 (133점)(pose.onnx): 관절 점 모델은')
    assert P(page, M + ".all()") == before   # 하나라도 틀리면 아무것도 안 바뀜
    for b, want in [(b'PK nope', '모델팩(.potatomodel) 파일이 아니에요'), (pack({'a.onnx': ok['pose']}, {'format': 'other'}), '모델팩 형식을 몰라요'), (pack({}, {'format': 'potato-modelpack/1', 'slots': {'pose': 'gone.onnx'}}), 'gone.onnx 파일이 없어요'), (pack({'a.onnx': ok['pose']}, {'format': 'potato-modelpack/1', 'slots': {'zzz': 'a.onnx'}}), '모르는 자리(zzz)')]:
        r = P(page, "async b => { try { await %s.readPack(Uint8Array.from(atob(b), c => c.charCodeAt(0)).buffer); return 'ok'; } catch (e) { return e.message; } }" % M, base64.b64encode(b).decode()); assert want in r, (want, r)
    assert import_pack(page, good); wait_toast(page, '모델팩 \'내-리깅-모델.potatomodel\'에서'); wait_toast(page, '혼자 쓰는 모델이에요')
    st = P(page, M + ".all()"); assert st['person']['cur'] == 5 and st['pose']['cur'] == 1 and st['eye']['hist'][0]['pack'] == '내-리깅-모델.potatomodel' and len(st['__packs']) == 1, st
    P(page, M + ".setOn('person', false)")
    p = P(page, M + ".undoPack().then(p => p.name)"); assert p == '내-리깅-모델.potatomodel'
    st = P(page, M + ".all()"); assert st['person']['cur'] == 3 and [v['ver'] for v in st['person']['hist']] == [2, 3] and st['person']['on'] is True and 'pose' not in st and 'eye' not in st and st['__packs'] == [], st
    assert not any(k.startswith('mymodel:pose:') for k in P(page, "__potato.store.idb.keys('blobs')"))
    assert import_pack(page, good)
    b64 = P(page, "(async () => { const z = await %s.exportPack(), u = new Uint8Array(await z.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); })()" % M)
    z = zipfile.ZipFile(io.BytesIO(base64.b64decode(b64))); man = json.loads(z.read('manifest.json'))
    assert man['format'] == 'potato-modelpack/1' and man['slots'] == {'person': 'person.onnx', 'eye': 'eye.onnx', 'pose': 'pose.onnx'} and '혼자 쓰는 모델' in man['license'] and z.read('pose.onnx') == ok['pose']
    r = P(page, "async b => (await %s.readPack(Uint8Array.from(atob(b), c => c.charCodeAt(0)).buffer)).manifest.slots" % M, b64); assert set(r) == {'person', 'eye', 'pose'}

    # ---- 5) 설정 칸 ----
    P(page, "__potato.run('ai.packs')"); page.wait_for_selector('.rig-mine .pack[data-slot="person"]')
    row = page.locator('.rig-mine .pack[data-slot="person"]'); t = row.inner_text(); assert '6판' in t and '기억한 판 2, 3, 6' in t, t
    assert '기본 모델을 써요' in page.locator('.rig-mine .pack[data-slot="detH"]').inner_text() and '실험' in page.locator('.rig-mine .pack[data-slot="samD"]').inner_text()
    row.locator('button', has_text='이전 판으로').click(); page.wait_for_function("__potato.ts.models.slotState('person').cur === 3")
    page.locator('.rig-mine .pack[data-slot="person"] input[type=radio]').first.check(); page.wait_for_function("__potato.ts.models.slotState('person').on === false")
    page.locator('.rig-mine .pack[data-slot="person"] select').select_option('6'); page.wait_for_function("__potato.ts.models.slotState('person').cur === 6 && __potato.ts.models.slotState('person').on")
    page.locator('.rig-mine .pack[data-slot="pose"] button', has_text='지우기').click(); page.click('.dlg-foot >> text=지우기'); page.wait_for_function("!__potato.ts.models.slotState('pose')")
    with page.expect_file_chooser() as fc: page.locator('.rig-mine .pack[data-slot="detN"] button', has_text='넣기…').click()
    p_ = os.path.join(D, '손.onnx'); open(p_, 'wb').write(onnx('yolo1', [('names', "{0: 'hand'}")])); fc.value.set_files(p_)
    page.wait_for_function("__potato.ts.models.curOf('detN') && __potato.ts.models.curOf('detN').name === '손.onnx'")
    assert page.locator('button', has_text='팩 넣기 전으로').count() == 1 and page.locator('button', has_text='모델팩 넣기…').count() == 1 and page.locator('button', has_text='견주기…').count() == 1
    assert not errs, errs
    br.close()
print('통과')
