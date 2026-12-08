# 리깅 학습 도구(포테리깅학습) 시험: 진짜 앱으로 내보낸 ZIP → 학습 도구가 자료를 합쳐 종류마다 Ultralytics 폴더로 이어 붙이는지 (가르치지는 않아요)
#   - ZIP 맨 위에 학습 도구 파일(.bat CRLF, 읽어보기 BOM, 코랩 노트), 내보낸 파일 = 저장소 파일 그대로
#   - 합치기: data- 폴더 여러 개, 같은 샘플은 판(revision)이 높은 것, 시험용(test)은 절대 안 넣음, 정답 글이 없는 그림(눈 상자 안 봄)은 그 종류에서 빼기
#   - YOLO 폴더: 그림은 images/ 한 곳 → 작업/자료-<종류>에 링크(또는 복사), Ultralytics check_det_dataset·verify_image_label 통과
#   - 관절 점 자료: COCO-WholeBody → 사람마다 133점, 클라우드에서만 하는 자리 안내
#   - export_onnx.check: 앱 판정과 같은 규칙 (작은 ONNX로), train.make_pack → 앱이 그 모델팩을 읽어요
#   - potato_pose(torch가 있을 때): SimCC 정답 ↔ 풀기, 손실, 무작위 모델 내보내기 → 검사 통과
#   python3 -I tests/rigkit.py
import base64, io, json, os, shutil, subprocess, sys, tempfile, zipfile
HERE = os.path.dirname(os.path.abspath(__file__)); KITSRC = os.path.join(HERE, '..', 'tools', 'rigkit')
sys.path.insert(0, HERE)
from tsfake import png_bytes, start, MAKER
from playwright.sync_api import sync_playwright
try: from ultralytics.data.utils import verify_image_label, check_det_dataset
except Exception: verify_image_label = None; print('ultralytics가 없어서 YOLO 자료 검사는 건너뛰어요')
try:
    import onnx, onnxruntime, numpy as np
    from onnx import helper, TensorProto
except Exception: onnx = None; print('onnx·onnxruntime이 없어서 모델 검사는 건너뛰어요')
try: import torch
except Exception: torch = None; print('torch가 없어서 관절 점 모델 시험은 건너뛰어요')

P = lambda page, js, arg=None: page.evaluate(js, arg) if arg is not None else page.evaluate(js)
D = tempfile.mkdtemp(); PIC = os.path.join(D, 'blank.png'); open(PIC, 'wb').write(png_bytes(64, 64, lambda x, y: (255, 255, 255, 255)))
KIT = os.path.join(D, 'kit')
def unzip(path):
    with zipfile.ZipFile(path) as z:
        for info in z.infolist(): z.extract(info, KIT)
    return z.namelist()
def run(*args, ok=0):
    r = subprocess.run([sys.executable, 'train.py', *args], cwd=os.path.join(KIT, '포테리깅학습'), capture_output=True, text=True, encoding='utf-8', timeout=600)
    assert r.returncode == ok, (args, r.returncode, r.stdout[-2000:], r.stderr[-2000:])
    return r.stdout
EXPORT = "(async () => { const T = __potato.ts; return T.list.runExport(await T.data.list(), {}, 'zip'); })()"
A = 40 * 52 + 20 * 26 + 10 * 13

with sync_playwright() as pw:
    br, page, errs = start(pw, [PIC]); P(page, MAKER)
    # ---- 1) 샘플 10개: 2개 시험용, 눈 상자 안 본 것 하나(학습용), 확정 → 내보내기 ----
    ids = [P(page, "s => TSMK(s)", k) for k in range(1, 11)]
    for i, sid in enumerate(ids):
        P(page, "([id, i]) => TSGT(id, s => { const g = s.persons[0].gt; g.kpGroups.body = 'checked'; g.eyeCheck = i === 3 ? 'todo' : 'checked'; s.review.checks = { count: true }; })", [sid, i])
        P(page, "([id, sp]) => __potato.ts.data.setSplit(id, sp)", [sid, 'test' if i < 2 else 'val' if i < 4 else 'train']); P(page, "id => TSOK(id)", sid)
    TEST, NOEYE = ids[:2], ids[3]
    with page.expect_download() as dl: P(page, EXPORT)
    names1 = unzip(dl.value.path())
    # 두 번째 내보내기: 눈 상자를 다 본 것으로 고쳐 다시 확정 (판이 올라가요) → 합칠 때 새 판이 이겨요
    P(page, "id => TSGT(id, s => { s.persons[0].gt.eyeCheck = 'checked'; })", NOEYE); P(page, "id => TSOK(id)", NOEYE)
    page.wait_for_timeout(1100)   # 폴더 이름(만든 때, 초 단위)이 달라지게
    with page.expect_download() as dl2: P(page, EXPORT)
    names2 = unzip(dl2.value.path())
    rev = P(page, "id => __potato.ts.data.get(id)", NOEYE)['revision']

    # ---- 2) 학습 도구 파일 ----
    root = os.path.join(KIT, '포테리깅학습')
    for n in ['train.py', 'potato_pose.py', 'export_onnx.py', 'bench.py']: assert open(os.path.join(root, n), 'rb').read() == open(os.path.join(KITSRC, n), 'rb').read(), n
    bat = open(os.path.join(root, '학습하기.bat'), 'rb').read(); assert bat.count(b'\r\n') == bat.count(b'\n') and b'chcp 65001' in bat and b'.venv' in bat and b'pause' in bat
    assert open(os.path.join(root, '읽어보기-학습도구.txt'), 'rb').read().startswith(b'\xef\xbb\xbf')
    nb = json.load(open(os.path.join(root, '코랩에서-학습하기.ipynb'), encoding='utf-8')); first = ''.join(nb['cells'][1]['source']) + ''.join(nb['cells'][2]['source'])
    assert '올려도 되는지' in first and 'UPLOAD_OK' in first and 'assert UPLOAD_OK' in ''.join(nb['cells'][6]['source'])   # 그림을 올리기 전에 한 번 더 물어요
    for nm in names1 + names2: assert not nm.startswith('포테리깅학습/data-') or '/yolo-' not in nm or '/images/' not in nm, nm   # 기본: YOLO 폴더에 그림 사본 없음
    datas = sorted(d for d in os.listdir(root) if d.startswith('data-')); assert len(datas) == 2, datas

    # ---- 3) 자료 합치기 (가르치지 않고) ----
    out = run('--dry-run', '--task', 'all-local')
    assert '학습 자료 폴더 2개를 합쳐요' in out and '샘플 10장 (학습용 6, 검증용 2, 시험용 2' in out, out
    rep = json.load(open(os.path.join(root, '작업', '자료-요약.json'), encoding='utf-8')); assert rep['samples'] == 10 and rep['split'] == {'train': 6, 'val': 2, 'test': 2}
    for kind in ['person', 'eye', 'head', 'hand']:
        y = rep['yolo'][kind]; base = os.path.join(root, '작업', '자료-' + kind)
        imgs = {sp: sorted(os.listdir(os.path.join(base, 'images', sp))) for sp in ('train', 'val')}
        assert not os.path.exists(os.path.join(base, 'images', 'test')) and not any(t in f for t in TEST for sp in imgs for f in imgs[sp])   # 시험용은 절대 안 들어가요
        assert y['train'] == 6 and y['val'] == 2 and len(imgs['train']) == 6 and len(imgs['val']) == 2, (kind, y)
        for sp in ('train', 'val'):
            for f in imgs[sp]:
                lab = os.path.join(base, 'labels', sp, f.rsplit('.', 1)[0] + '.txt'); assert os.path.exists(lab)
                src = os.path.join(root, datas[1], 'images', sp, f); assert open(os.path.join(base, 'images', sp, f), 'rb').read() == open(src, 'rb').read()
        if verify_image_label:
            dd = check_det_dataset(os.path.join(base, 'data.yaml')); assert dd['nc'] == 1 and dd['names'] == {0: kind}
            for sp in ('train', 'val'):
                for f in imgs[sp]:
                    r = verify_image_label((os.path.join(base, 'images', sp, f), os.path.join(base, 'labels', sp, f.rsplit('.', 1)[0] + '.txt'), '', False, 1, 0, 0, False)); assert r[0] is not None and r[8] == 0, (kind, f, r[-1])
    # 눈: 첫 내보내기에서는 NOEYE 그림의 정답 글이 없었지만, 두 번째(판이 높은 것)에서 생겨서 들어가요
    assert not os.path.exists(os.path.join(root, datas[0], 'yolo-det', 'eye', 'labels', 'val', NOEYE + '.txt')) and os.path.exists(os.path.join(root, datas[1], 'yolo-det', 'eye', 'labels', 'val', NOEYE + '.txt'))
    assert NOEYE + '.png' in os.listdir(os.path.join(root, '작업', '자료-eye', 'images', 'val'))
    i1 = json.load(open(os.path.join(root, datas[0], 'info.json'), encoding='utf-8')); i2 = json.load(open(os.path.join(root, datas[1], 'info.json'), encoding='utf-8'))
    r1 = next(s for s in i1['samples'] if s['id'] == NOEYE)['revision']; r2 = next(s for s in i2['samples'] if s['id'] == NOEYE)['revision']; assert r2 == rev and r2 > r1, (r1, r2, rev)
    # 첫 폴더만 있으면 눈 자료에서 빠져요 (판이 낮은 자료만으로)
    shutil.move(os.path.join(root, datas[1]), os.path.join(D, datas[1]))
    out = run('--dry-run', '--task', 'eye'); assert '샘플 10장' in out
    assert NOEYE + '.png' not in os.listdir(os.path.join(root, '작업', '자료-eye', 'images', 'val')) and json.load(open(os.path.join(root, '작업', '자료-요약.json'), encoding='utf-8'))['yolo']['eye']['noLabel'] == 1   # 눈 안 본 것 1 (시험용은 처음부터 안 세요)
    shutil.move(os.path.join(D, datas[1]), os.path.join(root, datas[1]))
    # 관절 점 자료: 사람마다 133점
    out = run('--dry-run', '--task', 'pose'); assert '[관절 점] 학습용 6명, 검증용 2명' in out, out
    sys.path.insert(0, root); import train as TR
    sets, sig = TR.build_pose(TR.merge(TR.find_data(TR.Path(root))))
    assert len(sets['train']) == 6 and all(len(x['kp']) == 133 and len(x['bbox']) == 4 for x in sets['train']) and not any(x['id'] in TEST for sp in sets for x in sets[sp])
    for t, w in (('isnet', '코랩'), ('people', '클라우드에서만'), ('samdec', '실험')): assert w in run('--task', t)
    # 자료가 없으면 안내
    empty = os.path.join(D, 'empty'); os.makedirs(empty); r = subprocess.run([sys.executable, os.path.join(root, 'train.py'), '--dry-run', '--data-root', empty], capture_output=True, text=True, encoding='utf-8'); assert r.returncode == 1 and '학습 자료가 없어요' in r.stdout

    # ---- 4) export_onnx.check: 앱 판정과 같은 규칙, 모델팩 → 앱이 읽어요 ----
    if onnx is not None:
        sys.path.insert(0, KITSRC); import export_onnx as EX
        def tiny(path, ins, outs, producer, meta=None):
            nodes, inits = [], []
            src = ins[0][0]; nodes.append(helper.make_node('ReduceMean', [src], ['m'], keepdims=0))
            for name, shape in outs:
                inits.append(helper.make_tensor(name + '_s', TensorProto.INT64, [len(shape)], shape)); nodes.append(helper.make_node('Expand', ['m', name + '_s'], [name]))
            g = helper.make_graph(nodes, 't', [helper.make_tensor_value_info(n, TensorProto.FLOAT, s) for n, s in ins], [helper.make_tensor_value_info(n, TensorProto.FLOAT, None) for n, _ in outs], inits)
            m = helper.make_model(g, opset_imports=[helper.make_opsetid('', 17)], producer_name=producer); m.ir_version = 8
            for k, v in (meta or {}).items(): p = m.metadata_props.add(); p.key, p.value = k, v
            onnx.save(m, path); return path
        pose = tiny(os.path.join(D, 'pose.onnx'), [('input', ['N', 3, 384, 288])], [('simcc_x', [1, 133, 576]), ('simcc_y', [1, 133, 768])], 'FAKE:pose', {'potato_slot': 'pose'})
        det = tiny(os.path.join(D, 'det.onnx'), [('images', [1, 3, 'H', 'W'])], [('output0', [1, 5, A])], 'FAKE:yolo1', {'names': "{0: 'person'}"})
        assert EX.check(pose, 'pose')['slot'] == 'pose' and EX.check(det, 'person')['slot'] == 'person' and EX.check(det, 'detP')['slot'] == 'detP'
        for path, slot, want in [(pose, 'person', "'관절 점 찾기 (133점)' 자리용"), (det, 'eye', '이름이 달라요 (person)'), (det, 'pose', '입력 이름이 input이 아니에요'),
                                 (tiny(os.path.join(D, 'p17.onnx'), [('input', [1, 3, 384, 288])], [('simcc_x', [1, 17, 576]), ('simcc_y', [1, 17, 768])], 'x'), 'pose', 'simcc_x [1,133,576]'),
                                 (tiny(os.path.join(D, 'nms.onnx'), [('images', [1, 3, 'H', 'W'])], [('output0', [1, 300, 5])], 'x'), 'person', 'NMS를 넣었거나'),
                                 (tiny(os.path.join(D, 'fix.onnx'), [('images', [1, 3, 640, 640])], [('output0', [1, 5, A])], 'x'), 'person', '크기가 고정된')]:
            try: EX.check(path, slot); assert False, (path, slot)
            except EX.Bad as e: assert want in str(e), (want, str(e))
        EX.add_meta(det, {'potato_slot': 'person', 'dataset_hash': 'ab' * 32}); assert EX.meta_of(det)[0]['dataset_hash'] == 'ab' * 32 and EX.meta_of(det)[1] == 17
        # train.make_pack: 결과 폴더의 .onnx를 자리마다 하나씩 → 앱이 그 모델팩을 그대로 넣어요 (흉내 일꾼은 producer로 모양을 알아요)
        res = os.path.join(root, '결과'); os.makedirs(res, exist_ok=True); shutil.copy(pose, os.path.join(res, '내-관절찾기.onnx')); shutil.copy(det, os.path.join(res, '내-사람찾기.onnx'))
        r = subprocess.run([sys.executable, '-c', "import train; r = train.make_pack({'hash': 'cd' * 32}); print(r[1])"], cwd=root, capture_output=True, text=True, encoding='utf-8'); assert r.returncode == 0, r.stderr
        pk = os.path.join(res, '내-리깅-모델.potatomodel'); z = zipfile.ZipFile(pk); man = json.loads(z.read('manifest.json'))
        assert man['format'] == 'potato-modelpack/1' and man['slots'] == {'pose': '내-관절찾기.onnx', 'person': '내-사람찾기.onnx'} and man['dataset_hash'] == 'cd' * 32 and '혼자 쓰는 모델' in man['license']
        P(page, """(() => { __potato.ai.aiFake(async m => { if (m.t === 'init') return { ep: 'wasm', threads: 1 }; if (m.t === 'load') return { ep: 'wasm' };
          if (m.t === 'probe') { const k = (new TextDecoder().decode(m.bytes).match(/FAKE:(\\w+)/) || [])[1];
            if (k === 'pose') return { inputs: ['input'], outputs: ['simcc_x', 'simcc_y'], runs: [[{ name: 'simcc_x', dims: [1, 133, 576] }, { name: 'simcc_y', dims: [1, 133, 768] }]] };
            return { inputs: ['images'], outputs: ['output0'], runs: [[{ name: 'output0', dims: [1, 5, %d] }]] }; } throw new Error('?'); }); })()""" % A)
        P(page, "(() => { const P = __potato.packs; return Promise.all(P.filesOf(['czWasm']).map(f => __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])))); })()")
        ok = P(page, "async b => __potato.ts.rigui.importPackFile(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], '내-리깅-모델.potatomodel'))", base64.b64encode(open(pk, 'rb').read()).decode())
        st = P(page, "__potato.ts.models.all()"); assert ok and st['pose']['hist'][0]['meta']['potato_slot'] == 'pose' and st['person']['hist'][0]['meta']['dataset_hash'] == 'ab' * 32, st
        print('모델 검사·모델팩을 확인했어요')

    # ---- 5) potato_pose (torch가 있을 때) ----
    if torch is not None and onnx is not None:
        sys.path.insert(0, KITSRC); import potato_pose as PP
        xy = torch.tensor([[[10.0, 20.0], [100.25, 300.5], [287.0, 383.0]]]); vis = torch.tensor([[1.0, 1.0, 0.0]])
        tx, ty, w = PP.simcc_targets(xy, vis); assert tx.shape == (1, 3, 576) and ty.shape == (1, 3, 768) and w.tolist() == [[1.0, 1.0, 0.0]]
        pk_, sc = PP.decode(tx, ty); assert (pk_[0, :2] - xy[0, :2]).abs().max() <= 0.5, pk_
        good, worse = float(PP.kl_loss(tx * 10, ty * 10, tx, ty, w)), float(PP.kl_loss(tx.roll(30, -1) * 10, ty * 10, tx, ty, w)); assert good < worse, (good, worse)
        torch.manual_seed(0); m = PP.DWPose().eval(); ck = os.path.join(D, 'rand.pt'); torch.save({'state_dict': m.state_dict()}, ck)
        r = EX.export_pose(ck, os.path.join(D, 'rand.onnx'), extra={'dataset_hash': 'ef' * 32}); assert r['slot'] == 'pose' and EX.meta_of(os.path.join(D, 'rand.onnx'))[0]['names'] == 'coco-wholebody-133'
        s = onnxruntime.InferenceSession(os.path.join(D, 'rand.onnx'), providers=['CPUExecutionProvider']); x = np.random.RandomState(0).randn(2, 3, 384, 288).astype(np.float32)
        o = s.run(None, {'input': x}); t = m(torch.from_numpy(x)); assert o[0].shape == (2, 133, 576) and np.abs(o[0] - t[0].detach().numpy()).max() < 1e-3   # 여러 장도 (batch)
        print('관절 점 모델 내보내기를 확인했어요')
    assert not errs, errs
    br.close()
shutil.rmtree(D, ignore_errors=True)
print('통과')
