# 내 리깅 모델 견주기 시험 (팩 없이, 흉내 낸 AI로)
#   - 지표가 학습 도구 bench.py와 똑같은지: AP50(101점 보간)·짝 맞추기·재현율·정밀도·사람 수, OKS·OKS AP·묶음별 PCK·좌우 바뀜·오차, 전경 IoU·경계 F
#   - 견주기: 확정한 시험용(test) 샘플만, 기본 모델 → 내 모델 차례로(같은 코드), 결과를 자료 지문(datasetHash)과 함께 저장, 표(우리말)·CSV·못한 샘플 열기
#   - 눈 견주기는 눈 상자를 '다 봤어요' 한 그림만
#   python3 -I tests/tsbench.py
import base64, json, math, os, random, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, '..', 'tools', 'rigkit'))
from tsfake import png_bytes, start, MAKER, FAKE
import bench as B
from playwright.sync_api import sync_playwright
try: import numpy as np
except ImportError: np = None; print('numpy가 없어서 윤곽 지표 견주기는 건너뛰어요')

P = lambda page, js, arg=None: page.evaluate(js, arg) if arg is not None else page.evaluate(js)
near = lambda a, b: (a is None and b is None) or (a is not None and b is not None and abs(a - b) < 1e-9)
def same(a, b, path=''):
    if isinstance(a, dict): assert set(a) == set(b), (path, a, b); [same(a[k], b[k], path + '.' + k) for k in a]
    else: assert near(a, b), (path, a, b)
A = 40 * 52 + 20 * 26 + 10 * 13
# 흉내 일꾼: 올린 바이트 크기를 적어 두고, 내 사람 찾기 모델(8바이트보다 큼)이면 상자를 옆으로 밀어 틀리게 찾아요. 살펴보기(probe)는 YOLO 모양
FAKE2 = FAKE.replace("if (m.t === 'load') { TSF.calls.push('load:' + m.key); return { ep: 'wasm' }; }",
  "if (m.t === 'load') { TSF.calls.push('load:' + m.key); TSF.size = TSF.size || {}; TSF.size[m.key] = m.bytes.byteLength; return { ep: 'wasm' }; }\n"
  "    if (m.t === 'probe') return { inputs: ['images'], outputs: ['output0'], runs: [[{ name: 'output0', dims: [1, 5, %d] }]] };" % A).replace(
  "      return { data: Float32Array.from(o), dims: [1, 5, 1] };", "      if (m.key === 'person' && TSF.size.person > 8) o[0] += (x1 - x0) * 0.8;\n      return { data: Float32Array.from(o), dims: [1, 5, 1] };")
assert FAKE2.count('TSF.size.person') == 1 and 'probe' in FAKE2
D = tempfile.mkdtemp(); PIC = os.path.join(D, 'blank.png'); open(PIC, 'wb').write(png_bytes(64, 64, lambda x, y: (255, 255, 255, 255)))
def varint(n):
    o = b''
    while True:
        b = n & 127; n >>= 7; o += bytes([b | (128 if n else 0)])
        if not n: return o
ld = lambda f, b: varint(f * 8 + 2) + varint(len(b)) + b
ONNX = b'\x08\x09' + ld(2, b'FAKE:yolo1') + ld(7, b'\x0a\x01x' * 60) + ld(8, b'\x08\x14') + ld(14, ld(1, b'names') + ld(2, b"{0: 'person'}")) + ld(14, ld(1, b'dataset_hash') + ld(2, b'ef' * 32))

with sync_playwright() as pw:
    br, page, errs = start(pw, [PIC]); P(page, MAKER)
    BJ = "__potato.ts.bench"

    # ---- 1) 지표가 bench.py와 같아요 (무작위 자료) ----
    rnd = random.Random(7)
    for t in range(6):
        per = []
        for _ in range(rnd.randint(1, 6)):
            gt = [[rnd.uniform(0, 200), rnd.uniform(0, 200), rnd.uniform(10, 80), rnd.uniform(10, 80)] for _ in range(rnd.randint(0, 4))]
            pred = [[g[0] + rnd.uniform(-15, 15), g[1] + rnd.uniform(-15, 15), g[2] * rnd.uniform(0.7, 1.3), g[3] * rnd.uniform(0.7, 1.3), rnd.random()] for g in gt if rnd.random() < 0.8]
            pred += [[rnd.uniform(0, 200), rnd.uniform(0, 200), rnd.uniform(10, 80), rnd.uniform(10, 80), rnd.random() * 0.6] for _ in range(rnd.randint(0, 3))]
            per.append([pred, gt])
        thr = [0.25, 0.4, 0.33][t % 3]
        js, jpi = P(page, "([per, thr]) => %s.detMetrics(per, thr)" % BJ, [per, thr]); py, ppi = B.det_metrics([(p, g) for p, g in per], thr)
        same(js, py); assert all(near(a, b) for a, b in zip(jpi, ppi)), (jpi, ppi)
        assert P(page, "([p, g]) => %s.match(p, g)" % BJ, per[0]) == [list(x) for x in B.match(*per[0])]
    preds = [[rnd.random(), rnd.random() < 0.6] for _ in range(40)]
    assert near(P(page, "([p, n]) => %s.ap50(p, n)" % BJ, [preds, 30]), B.ap50([tuple(p) for p in preds], 30)) and P(page, "%s.ap50([], 0)" % BJ) is None
    rows = []
    for _ in range(5):
        bb = [rnd.uniform(0, 100), rnd.uniform(0, 100), rnd.uniform(80, 200), rnd.uniform(120, 300)]
        gt = [[bb[0] + rnd.uniform(0, bb[2]), bb[1] + rnd.uniform(0, bb[3]), rnd.choice([0, 1, 2, 2, 2])] for _ in range(133)]
        pred = [[x + rnd.gauss(0, 6), y + rnd.gauss(0, 6), rnd.random()] for x, y, _ in gt]
        if rnd.random() < 0.5: pred[5], pred[6] = pred[6], pred[5]
        rows.append([pred, gt, bb[2] * bb[3] * 0.5, bb])
    rows.append([rows[0][0], [[0, 0, 0]] * 133, 100, [0, 0, 10, 10]])   # 정답 점이 없는 사람은 세지 않아요
    js, jol = P(page, "r => %s.poseMetrics(r)" % BJ, rows); py, pol = B.pose_metrics(rows); same(js, py); assert all(near(a, b) for a, b in zip(jol, pol))
    assert P(page, "__potato.ts.kp.SIGMAS.length") == 133 and P(page, "__potato.ts.kp.SIGMAS") == B.SIGMAS   # 시그마 133개가 같아요 (null 없음)
    if np is not None:
        pairs, pj = [], []
        for _ in range(4):
            W, H = rnd.randint(20, 50), rnd.randint(20, 50)
            g = np.zeros((H, W), bool); g[rnd.randint(0, 8):rnd.randint(12, H), rnd.randint(0, 8):rnd.randint(12, W)] = True
            p = np.roll(g, rnd.randint(-3, 3), axis=rnd.randint(0, 1)); p[rnd.randint(0, H - 1), :] ^= True
            pairs.append((p, g)); pj.append([p.flatten().astype(int).tolist(), g.flatten().astype(int).tolist(), W, H])
        pairs.append((np.zeros((5, 5), bool), np.zeros((5, 5), bool))); pj.append([[0] * 25, [0] * 25, 5, 5])
        js, jiou = P(page, "p => %s.maskMetrics(p.map(([a, b, W, H]) => [Uint8Array.from(a), Uint8Array.from(b), W, H]))" % BJ, pj); py, piou = B.mask_metrics(pairs)
        same(js, py); assert all(near(a, b) for a, b in zip(jiou, piou))
    print('지표가 bench.py와 같아요')

    # ---- 2) 시험용 샘플 만들기: 6개 중 3개를 시험용으로, 하나는 눈 상자를 안 봄 ----
    P(page, FAKE2)
    ids = [P(page, "s => TSMK(s)", k) for k in range(1, 7)]
    for i, sid in enumerate(ids):
        # 사람 정답 = 흉내 사람 찾기가 그림 전체에서 찾는 상자 (무늬가 여러 덩어리여도 기본 모델은 다 맞게)
        P(page, """([id, i]) => TSGT(id, async (s, R) => { const g = s.persons[0].gt, b = await __potato.ts.data.img(id), W = b.width, H = b.height, q = (await __potato.ts.shim.rigYolo('person', b, W, H, { x: 0, y: 0, w: W, h: H }, null))[0];
          const m = new Uint8Array(W * H); for (let y = Math.round(q.y); y < Math.round(q.y + q.h); y++) for (let x = Math.round(q.x); x < Math.round(q.x + q.w); x++) m[y * W + x] = 1; g.mask.visible = R.encode(m, W, H);
          g.kpGroups.body = 'checked'; g.eyeCheck = i === 1 ? 'todo' : 'checked'; s.review.checks = { count: true }; })""", [sid, i])
        if i < 3: P(page, "([id]) => __potato.ts.data.setSplit(id, 'test')", [sid])
        else: P(page, "([id]) => __potato.ts.data.setSplit(id, 'train')", [sid])
        P(page, "id => TSOK(id)", sid)
    TEST = ids[:3]
    ts = P(page, "(async () => { const r = await %s.testSet(); return [r.items.map(it => it.s.id), r.datasetHash, r.all]; })()" % BJ)
    assert sorted(ts[0]) == sorted(TEST) and ts[2] == 6
    revs = {i: P(page, "id => __potato.ts.data.get(id)", i)['revision'] for i in TEST}
    import hashlib; assert ts[1] == hashlib.sha256('\n'.join(sorted(f'{i}:{revs[i]}' for i in TEST)).encode()).hexdigest()
    # 내 모델이 없으면 견줄 수 없어요
    e = P(page, "%s.runBench('person', { noPacks: true }).then(() => 'ok', e => e.message)" % BJ); assert '넣은 내 모델이 없어요' in e, e
    assert P(page, "async b => __potato.ts.rigui.addRig('person', new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], '내-사람찾기.onnx'))", base64.b64encode(ONNX).decode())

    # ---- 3) 견주기: 기본 모델은 맞게, 내 모델은 옆으로 밀려 틀리게 찾아요 ----
    P(page, "TSF.calls.length = 0")
    rec = P(page, "%s.runBench('person', { noPacks: true })" % BJ)
    assert rec['format'] == 'potato-bench/1' and rec['slot'] == 'person' and rec['datasetHash'] == ts[1] and sorted(rec['samples']) == sorted(TEST) and rec['mine']['ver'] == 1 and rec['mine']['datasetHash'] == 'ef' * 32
    mb, mm = rec['metrics']['base'], rec['metrics']['mine']
    assert mb['ap50'] > 0.99 and mb['recall'] == 1 and mb['count'] == 1 and mb['gt'] == 3 and mm['ap50'] == 0 and mm['recall'] == 0, rec['metrics']
    assert all(rec['per']['base'][i] == 1 and rec['per']['mine'][i] == 0 for i in TEST), rec['per']
    calls = P(page, "TSF.calls"); runs = [c for c in calls if c.startswith('run:person') or c.startswith('load:person')]
    assert runs == ['load:person'] + ['run:person'] * 3 + ['load:person'] + ['run:person'] * 3, runs   # 기본 → 내 모델 차례로 (바꿀 때 다시 올려요)
    assert P(page, "__potato.ts.models.useMine('person')") is True   # 견주기가 끝나면 원래대로
    m = P(page, "k => __potato.ts.data.metaGet(k)", 'bench:' + P(page, "t => __potato.ts.exp.stamp(new Date(t))", rec['at']) + ':person'); assert m and m['datasetHash'] == rec['datasetHash'] and m['metrics'] == rec['metrics']
    # 표·CSV·못한 샘플
    rows_ = P(page, "r => %s.rows('person', r.metrics.base, r.metrics.mine)" % BJ, rec)
    assert [r['label'] for r in rows_] == ['상자 AP50', '재현율 (놓치지 않은 비율)', '정밀도 (맞게 찾은 비율)', '사람 수 맞힌 그림'] and rows_[0]['base'] == '100.0' and rows_[0]['mine'] == '0.0' and rows_[0]['diff'] == '-100.0' and rows_[0]['better'] == -1
    csv = P(page, "r => %s.csv(r)" % BJ, rec); assert csv.startswith('﻿"샘플","기본","내 모델","차이"') and csv.count('\r\n') == 4 and ',1,0,-1' in csv, csv
    P(page, "r => %s.showBench(r)" % BJ, rec); page.wait_for_selector('.ts-bench-dlg')
    tx = page.locator('.ts-bench-dlg').inner_text(); assert '확정한 시험용 샘플 3장' in tx and '20장보다 적어서' in tx and '내 모델이 더 못한 샘플' in tx and '상자 AP50' in tx, tx
    page.locator('.ts-bench-dlg button.link').first.click(); page.wait_for_function("window.__tsDbg && window.__tsDbg.S.s && %s.includes(window.__tsDbg.S.s.id)" % json.dumps(TEST))
    page.keyboard.press('Escape'); page.wait_for_selector('.ts-dlg', state='detached')

    # ---- 4) 눈: 눈 상자를 안 본 그림(시험용 1개)은 빼요. 관절 점도 견줘요 ----
    EYE = b'\x08\x09' + ld(2, b'FAKE:yolo1') + ld(7, b'\x0a\x01x' * 61) + ld(8, b'\x08\x14') + ld(14, ld(1, b'names') + ld(2, b"{0: 'eye'}"))
    assert P(page, "async b => __potato.ts.rigui.addRig('eye', new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'eye.onnx'))", base64.b64encode(EYE).decode())
    rec = P(page, "%s.runBench('eye', { noPacks: true })" % BJ); assert rec['metrics']['base']['images'] == 2 and set(rec['per']['base']) == {TEST[0], TEST[2]}, rec['metrics']
    POSE = b'\x08\x09' + ld(2, b'FAKE:pose') + ld(7, b'\x0a\x01x' * 62) + ld(8, b'\x08\x14')
    P(page, "(async b => { const u8 = Uint8Array.from(atob(b), c => c.charCodeAt(0)); await __potato.ts.models.addVersion('pose', 'pose.onnx', u8, { slot: 'pose', meta: {} }); })", base64.b64encode(POSE).decode())
    rec = P(page, "%s.runBench('pose', { noPacks: true })" % BJ); mp = rec['metrics']['base']
    assert mp['persons'] == 3 and mp['oks'] is not None and set(mp['pck']) == {'body', 'foot', 'face', 'lhand', 'rhand'} and rec['metrics']['mine'] == mp, rec['metrics']   # 흉내 관절은 기본·내 모델이 같아요
    # 명령으로 열기: 견줄 자리 고르기
    P(page, "__potato.run('ai.rigBench')"); page.wait_for_selector('.dlg >> text=확정한 시험용 샘플 3장으로')
    assert page.locator('.dlg input[name=tsb]').count() == 3; page.click('.dlg-foot >> text=취소')
    assert not errs, errs
    br.close()
print('통과')
