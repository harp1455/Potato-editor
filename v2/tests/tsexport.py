# Training Studio 내보내기 시험 (팩 없이, 흉내 낸 AI로 만든 무늬 그림 샘플)
#   - 확정만 나감, 지운 사람·빈 마스크 사람 빠짐, 짐작한 점·안 본 묶음·그림 밖 점 = (0, 0, 0), 가려진 모양은 확실할 때만 따로
#   - COCO 파일을 pycocotools COCO()로 읽고 마스크를 풀어 원래 정답과 같은지, 관절 17·133개, WholeBody *_valid·*_box
#   - YOLO 윤곽: 줄 형식(0~1, 짝수 개), Ultralytics 자료 검사(verify_image_label·check_det_dataset), 다각형을 칠한 것 ≈ 마스크
#   - YOLO 상자(사람·머리·손·눈), 그림에 NAI 글자 칸 없음, info.json(datasetHash), engine-issues.json
#   - 나누기 결정성(두 번 내보내도 같음, 자료를 더해도 잠긴 것 안 움직임), 비슷한 그림 = 같은 나누기, 거의 같은 그림은 하나만
#   - 여러 덩어리 잇기 = Ultralytics merge_multi_segment와 같은 결과, 흰칠 학습(czlearn)의 다각형 함수는 poly.js에서 그대로
#   pycocotools·ultralytics가 없으면 그 부분만 건너뛰어요 (pip install pycocotools ultralytics)
#   python3 -I tests/tsexport.py
import base64, contextlib, hashlib, io, json, os, random, sys, tempfile, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tsfake import png_bytes, png_chunks, start, MAKER, rle_decode
from playwright.sync_api import sync_playwright
try:
    from pycocotools.coco import COCO; from pycocotools import mask as MU
except ImportError: COCO = None; print('pycocotools가 없어서 COCO 읽기 검사는 건너뛰어요')
try:
    import numpy as np
    from ultralytics.data.utils import verify_image_label, check_det_dataset
    from ultralytics.data.converter import merge_multi_segment
except Exception: verify_image_label = None; print('ultralytics가 없어서 YOLO 자료 검사는 건너뛰어요')
try: from PIL import Image, ImageDraw
except ImportError: Image = None

P = lambda page, js, arg=None: page.evaluate(js, arg) if arg is not None else page.evaluate(js)
D = tempfile.mkdtemp(); PIC = os.path.join(D, 'blank.png'); open(PIC, 'wb').write(png_bytes(64, 64, lambda x, y: (255, 255, 255, 255)))
GROUPS = {'body': (0, 16), 'foot': (17, 22), 'face': (23, 90), 'lhand': (91, 111), 'rhand': (112, 132)}
gof = lambda i: next(g for g, (a, b) in GROUPS.items() if a <= i <= b)
# 내보내기 → ZIP(base64) → {이름: 바이트}
BUILD = """async o => { const T = __potato.ts, all = await T.data.list(), r = await T.exp.build(all, o), z = await T.files.makeZip(r.files);
  const u = new Uint8Array(await z.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return [btoa(s), r.dir, r.problems, r.skipped]; }"""


def export(page, o):
    b64, d, probs, skipped = P(page, BUILD, o)
    z = zipfile.ZipFile(io.BytesIO(base64.b64decode(b64)))
    files = {n[len(d) + 1:]: z.read(n) for n in z.namelist()}
    assert all(n.startswith(d + '/') for n in z.namelist())
    return files, probs, skipped


def want_kp(s, p):   # 파이썬으로 따로 계산한 '정답으로 나갈 점'
    g, W, H, out = p['gt'], s['image']['w'], s['image']['h'], []
    for i in range(133):
        ok = g['kpGroups'][gof(i)] == 'checked' and not g['kp']['est'][i] and g['kp']['v'][i] > 0 and 0 <= g['kp']['x'][i] < W and 0 <= g['kp']['y'][i] < H
        out.append([round(g['kp']['x'][i] * 100) / 100, round(g['kp']['y'][i] * 100) / 100, g['kp']['v'][i]] if ok else [0, 0, 0])
    return out


def poly_mask(line, W, H):
    v = [float(t) for t in line.split()[1:]]; im = Image.new('L', (W, H), 0)
    ImageDraw.Draw(im).polygon([(v[i] * W, v[i + 1] * H) for i in range(0, len(v), 2)], fill=1)
    return bytearray(im.tobytes())


def poly_ok(line, m, W, H):   # 다각형이 마스크를 덮는 비율 ≥ 0.9, 넓이(신발끈 공식, 폭 0 다리는 0) ≈ 마스크 넓이
    v = [float(t) for t in line.split()[1:]]; pts = [(v[i] * W, v[i + 1] * H) for i in range(0, len(v), 2)]
    area = abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))) / 2
    cover = sum(x & y for x, y in zip(poly_mask(line, W, H), m)) / max(1, sum(m))
    return cover, area / max(1, sum(m))

with sync_playwright() as pw:
    br, page, errs = start(pw, [PIC]); P(page, MAKER)

    # ---- 0) 여러 덩어리 잇기 = Ultralytics merge_multi_segment, 다각형 ----
    rnd = random.Random(3)
    for n in [2, 3, 5]:
        segs = [[[rnd.randint(0, 200), rnd.randint(0, 200)] for _ in range(rnd.randint(3, 9))] for _ in range(n)]
        mine = P(page, "s => __potato.ts.poly.mergeSegments(s)", segs)
        if verify_image_label:
            ref = np.concatenate(merge_multi_segment([sum(s, []) for s in segs]), axis=0).tolist()
            assert mine == ref, (n, mine, ref)
    sq = P(page, "(() => { const W = 40, H = 30, m = new Uint8Array(W * H); for (let y = 5; y < 15; y++) for (let x = 3; x < 13; x++) m[y * W + x] = 1; for (let y = 20; y < 28; y++) for (let x = 25; x < 38; x++) m[y * W + x] = 1; return __potato.ts.poly.maskPolys(m, W, H); })()")
    assert len(sq) == 2 and sorted(map(tuple, sq[0])) == sorted([(3.5, 5.5), (12.5, 5.5), (12.5, 14.5), (3.5, 14.5)]), sq   # 화소 가운데 좌표

    # ---- 1) 샘플 만들기: A(가득 고친 것), A2(A와 거의 같은 그림), B~F(다른 그림), 미검수·검수중·제외, 사람을 지운 것, 빈 마스크 ----
    A = P(page, "TSMK(1)"); A2 = P(page, "TSMK(1, { tweak: true })")
    others = [P(page, "s => TSMK(s)", k) for k in range(2, 9)]
    UN, INR, EXC, REM, EMP = [P(page, "s => TSMK(s)", k) for k in range(20, 25)]
    sa, sa2 = P(page, "id => __potato.ts.data.get(id)", A), P(page, "id => __potato.ts.data.get(id)", A2)
    assert sa2['dup']['group'] == A and A in sa2['dup']['near'] and A2 in sa['dup']['near'], (sa['dup'], sa2['dup'])   # 비슷한 그림 묶음 = 먼저 만든 것
    d = P(page, "([a, b]) => __potato.ts.data.hamming(a, b)", [sa['image']['dhash'], sa2['image']['dhash']]); assert d <= 2, d
    assert all(P(page, "id => __potato.ts.data.get(id)", o)['dup']['group'] == o for o in others)
    EDIT_A = r"""async id => TSGT(id, (s, R) => { const p = s.persons[0], g = p.gt, W = s.image.w, H = s.image.h, b = p.ai.box, vis = R.decode(g.mask.visible);
      g.kpGroups.body = 'checked'; g.kpGroups.foot = 'na'; g.kpGroups.lhand = 'checked';
      g.kp.v[7] = 1; g.kp.est[7] = 1; g.kp.v[9] = 1; g.kp.x[10] = -5; g.kp.v[10] = 2; g.kp.x[3] = 30.123; g.kp.y[3] = 44.567;
      for (let i = 91; i <= 111; i++) { g.kp.x[i] = b[0] + 10 + (i - 91) * 2; g.kp.y[i] = b[1] + 20 + (i - 91); g.kp.v[i] = 2; g.kp.src[i] = 1; }
      g.kp.est[95] = 1;
      const lab = (f) => { const m = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) if (vis[i] && f(i % W, (i / W) | 0)) m[i] = 1; return R.encode(m, W, H); };
      const y0 = b[1], y1 = b[1] + b[3];
      g.parts.hair = { visible: lab((x, y) => y < y0 + 30) }; g.parts.head = { visible: lab((x, y) => y >= y0 + 30 && y < y0 + 60) };
      g.parts.torso = { visible: lab((x, y) => y >= y0 + 60 && x >= b[0] + 30), amodal: R.encode(new Uint8Array(W * H).fill(1), W, H), amodalSure: false };
      g.parts.hand_l = { visible: lab((x, y) => y >= y0 + 60 && x < b[0] + 30) };
      g.partOrder = ['hand_l', 'hair', 'neck', 'head', 'torso'];
      const am = new Uint8Array(W * H); for (let y = Math.floor(y0); y < Math.min(H, y1 + 20); y++) for (let x = Math.floor(b[0]); x < Math.min(W, b[0] + b[2]); x++) am[y * W + x] = 1;
      g.mask.amodal = R.encode(am, W, H); g.mask.amodalSure = true;
      g.eyes = [{ side: 'l', box: [50, 60, 12, 8], v: 2 }, { side: 'r', box: [70, 60, 12, 8], v: 1 }]; g.eyeCheck = 'checked';
      s.review.checks = { count: true };
      s.errors.push({ code: 'rig.weight', stage: 'rig', pid: 'p1', auto: false, note: '팔 들면 옆구리가 딸려와요' });
      const m2 = new Uint8Array(W * H); for (let y = H - 30; y < H - 6; y++) for (let x = 4; x < 30; x++) m2[y * W + x] = 1; m2[(H - 3) * W + 2] = 1; for (let y = H - 30; y < H - 20; y++) for (let x = W - 30; x < W - 6; x++) m2[y * W + x] = 1;
      const z = n => new Array(133).fill(n);
      s.persons.push({ pid: 'p2', name: '캐릭터 2', order: 1, ai: null, gt: { mask: { visible: R.encode(m2, W, H), amodal: null, amodalSure: false }, parts: {}, partOrder: [], kp: { x: z(0), y: z(0), v: z(0), est: z(0), src: z(0) }, kpGroups: { body: 'na', foot: 'na', face: 'na', lhand: 'na', rhand: 'na' }, eyes: [], eyeCheck: 'na' } });
      s.depth.personOrder = ['p2', 'p1']; })"""
    P(page, EDIT_A, A)
    for o in others + [A2]: P(page, "id => TSGT(id, s => { s.persons[0].gt.kpGroups.body = 'checked'; s.review.checks = { count: true }; })", o)
    # 눈 상자: others[0]만 '다 봤어요'를 안 해요 → 이 그림은 눈 찾기 자료에서 빠져요. 나머지는 다 봤어요
    EYE_TODO = others[0]
    assert P(page, "id => __potato.ts.data.get(id)", EYE_TODO)['persons'][0]['gt']['eyeCheck'] == 'todo'
    for o in others[1:]: P(page, "id => TSGT(id, s => { s.persons[0].gt.eyeCheck = 'checked'; })", o)
    P(page, "id => TSGT(id, s => { s.persons[0].removed = true; s.review.checks = { count: true }; })", REM)
    P(page, "id => TSGT(id, (s, R) => { s.persons[0].gt.mask.visible = R.encode(new Uint8Array(s.image.w * s.image.h), s.image.w, s.image.h); })", EMP)
    P(page, "id => TSGT(id, s => { s.persons[0].gt.kpGroups.body = 'checked'; })", INR)
    P(page, "id => __potato.ts.data.setStatus(id, 'excluded', '시험')", EXC)
    P(page, "id => TSGT(id, s => { s.errors.push({ code: 'rig.map', stage: 'rig', pid: 'p1', auto: false }); })", INR)
    # 확정: A2 먼저, A 나중 (거의 같은 그림 중 최근 것 = A만 나가요). A는 A2의 나누기를 따라가요
    for i in [A2] + others + [REM, EMP]: P(page, "id => TSOK(id)", i)
    P(page, "id => TSOK(id)", A)
    sa, sa2 = P(page, "id => __potato.ts.data.get(id)", A), P(page, "id => __potato.ts.data.get(id)", A2)
    assert sa['split']['set'] == sa2['split']['set'] and sa['split']['by'] == 'group' and sa2['split']['by'] == 'hash' and sa2['split']['set'] == P(page, "g => __potato.ts.data.splitOf(g)", A), (sa['split'], sa2['split'])
    allS = {i: P(page, "id => __potato.ts.data.get(id)", i) for i in [A, A2, UN, INR, EXC, REM, EMP] + others}

    # ---- 2) 내보내기 ----
    files, probs, skipped = export(page, {'stamp': '20260101-000000', 'yoloImages': True})
    info = json.loads(files['info.json'])
    exported = sorted([A, REM, EMP] + others); assert sorted(x['id'] for x in info['samples']) == exported, info['samples']
    assert [x['id'] for x in skipped] == [A2] and '거의 같은 그림' in skipped[0]['why']
    imgs = sorted(n for n in files if n.startswith('images/'))
    assert imgs == sorted(f"images/{allS[i]['split']['set']}/{i}.png" for i in exported), imgs   # 잠근 나누기 그대로
    for n in imgs:   # 그림: PNG, 글자 칸 없음, 저장한 크기 그대로
        ch = png_chunks(files[n]); assert [t for t, _ in ch if t != b'IDAT'] == [b'IHDR', b'IEND'], n
    # 문제 알림(한국어)
    msgs = [p['msg'] for p in probs]
    assert any('관절 점 1개가 그림 밖' in m for m in msgs) and any('보이는 곳 마스크가 비어 있어서' in m for m in msgs) and any('확정하지 않은 샘플 2개' in m for m in msgs) and any('제외한 샘플 1개' in m for m in msgs), msgs
    assert any("'사람 수가 맞아요'를 체크하지 않았어요" in p['msg'] and p['id'] == EMP for p in probs) and any('얼굴·오른손 점은' in p['msg'] and p['id'] == A for p in probs), msgs
    assert any('짐작한 점 2개' in p['msg'] and p['id'] == A for p in probs), msgs
    assert [p['id'] for p in probs if '눈 상자를' in p['msg']] == [EYE_TODO], msgs

    # COCO: 확정만, 사람 = 보이는 마스크 그대로, 지운 사람·빈 마스크 사람 빠짐, 앞뒤 차례
    split_of = {i: allS[i]['split']['set'] for i in exported}; spA = split_of[A]
    inst = {sp: json.loads(files[f'coco/instances_{sp}.json']) for sp in ('train', 'val', 'test')}
    ann_by_img = {}
    for sp, J in inst.items():
        for im in J['images']: assert split_of[im['potato_id']] == sp and im['file_name'] == im['potato_id'] + '.png'
        for a in J['annotations']: ann_by_img.setdefault(next(im['potato_id'] for im in J['images'] if im['id'] == a['image_id']), []).append(a)
    assert REM not in ann_by_img and EMP not in ann_by_img and len(ann_by_img[A]) == 2 and all(len(ann_by_img[o]) == 1 for o in others)
    aA = {a['potato_pid']: a for a in ann_by_img[A]}; assert aA['p2']['depth_order'] == 0 and aA['p1']['depth_order'] == 1
    for pid, a in aA.items():
        gp = next(p for p in sa['persons'] if p['pid'] == pid)['gt']['mask']['visible']
        assert a['segmentation'] == gp and a['area'] == sum(rle_decode(gp)) and a['iscrowd'] == 0
    if COCO:
        for sp in ('train', 'val', 'test'):
            for kind in ('instances', 'parts', 'person_keypoints', 'coco_wholebody', 'amodal'):
                path = os.path.join(D, f'{kind}_{sp}.json'); open(path, 'wb').write(files[f'coco/{kind}_{sp}.json'])
                with contextlib.redirect_stdout(io.StringIO()): c = COCO(path)
                for a in c.loadAnns(c.getAnnIds()):
                    m = c.annToMask(a); assert m.sum() == a['area'] and list(MU.toBbox(c.annToRLE(a))) == a['bbox'], (kind, a['id'])
                    if kind == 'instances':
                        im = c.loadImgs(a['image_id'])[0]; assert m.shape == (im['height'], im['width'])
                        assert bytearray(m.flatten().tolist()) == rle_decode(a['segmentation'])
        print('pycocotools로 COCO 파일 15개를 읽고 마스크를 풀어 봤어요')
    # 관절: 17 / 133, 짐작·안 본 묶음·그림 밖 = 0, 가려짐(1)은 그대로
    kp17 = json.loads(files[f'coco/person_keypoints_{spA}.json']); wb = json.loads(files[f'coco/coco_wholebody_{spA}.json'])
    assert len(kp17['categories'][0]['keypoints']) == 17 and len(kp17['categories'][0]['skeleton']) == 19 and len(wb['categories'][0]['keypoints']) == 133
    imA = next(im['id'] for im in wb['images'] if im['potato_id'] == A)
    w1 = next(a for a in wb['annotations'] if a['image_id'] == imA and a['potato_pid'] == 'p1'); k1 = next(a for a in kp17['annotations'] if a['image_id'] == imA and a['potato_pid'] == 'p1')
    flat = w1['keypoints'] + w1['foot_kpts'] + w1['face_kpts'] + w1['lefthand_kpts'] + w1['righthand_kpts']
    assert len(w1['keypoints']) == 51 and len(w1['foot_kpts']) == 18 and len(w1['face_kpts']) == 204 and len(w1['lefthand_kpts']) == 63 and len(w1['righthand_kpts']) == 63 and len(flat) == 399
    pA1 = sa['persons'][0]; want = want_kp(sa, pA1)
    assert [flat[i * 3:i * 3 + 3] for i in range(133)] == want, 'WholeBody 점이 규칙과 달라요'
    assert k1['keypoints'] == w1['keypoints'] and k1['num_keypoints'] == w1['num_keypoints'] == 15
    assert flat[7 * 3:7 * 3 + 3] == [0, 0, 0] and flat[10 * 3:10 * 3 + 3] == [0, 0, 0] and flat[9 * 3 + 2] == 1 and flat[3 * 3:3 * 3 + 2] == [30.12, 44.57] and flat[95 * 3:95 * 3 + 3] == [0, 0, 0]
    assert all(v == 0 for v in w1['foot_kpts'] + w1['face_kpts'] + w1['righthand_kpts']) and w1['foot_valid'] is False and w1['face_valid'] is False and w1['righthand_valid'] is False and w1['face_box'] == [0, 0, 0, 0]
    lh = [(want[i][0], want[i][1]) for i in range(91, 112) if want[i][2]]; x0, x1 = min(p[0] for p in lh), max(p[0] for p in lh); y0, y1 = min(p[1] for p in lh), max(p[1] for p in lh)
    assert w1['lefthand_valid'] is True and abs(w1['lefthand_box'][0] - (x0 - (x1 - x0) * 0.1)) < 0.02 and abs(w1['lefthand_box'][2] - (x1 - x0) * 1.2) < 0.03, w1['lefthand_box']
    w2 = next(a for a in wb['annotations'] if a['image_id'] == imA and a['potato_pid'] == 'p2'); assert w2['num_keypoints'] == 0 and set(w2['keypoints']) == {0}
    # 다른 샘플: 몸만 '다 봤어요' → 몸 점만, 나머지(점수 낮은 AI 발 점 포함) 0
    for o in others:
        J = json.loads(files[f'coco/coco_wholebody_{split_of[o]}.json']); im = next(i['id'] for i in J['images'] if i['potato_id'] == o)
        a = next(x for x in J['annotations'] if x['image_id'] == im); f = a['keypoints'] + a['foot_kpts'] + a['face_kpts'] + a['lefthand_kpts'] + a['righthand_kpts']
        got, exp_ = [f[i * 3:i * 3 + 3] for i in range(133)], want_kp(allS[o], allS[o]['persons'][0])
        assert got == exp_ and set(a['foot_kpts']) == {0} and a['num_keypoints'] == sum(1 for q in exp_[:17] if q[2]) >= 15, ([(i, g, e) for i, (g, e) in enumerate(zip(got, exp_)) if g != e], a['num_keypoints'])
    # 부위: 20가지, 사람마다·부위마다 하나, 차례(0 = 맨 앞, 빈 부위는 셈에서 빼요)
    parts = json.loads(files[f'coco/parts_{spA}.json']); assert [c['name'] for c in parts['categories']][:4] == ['hair', 'head', 'neck', 'torso'] and len(parts['categories']) == 20
    pa = {parts['categories'][a['category_id'] - 1]['name']: a for a in parts['annotations'] if a['image_id'] == imA}
    assert set(pa) == {'hair', 'head', 'torso', 'hand_l'} and [pa[n]['part_order'] for n in ['hand_l', 'hair', 'head', 'torso']] == [0, 1, 2, 3] and pa['hair']['person_id'] == aA['p1']['id']
    assert pa['hair']['segmentation'] == pA1['gt']['parts']['hair']['visible']
    # 가려진 모양: 사람 것(확실)만, 부위 것(확실 아님)은 없음. 보이는 곳 정답과 따로
    am = json.loads(files[f'coco/amodal_{spA}.json'])['annotations']; assert len(am) == 1 and am[0]['category_id'] == 1 and am[0]['visible_id'] == aA['p1']['id'] and am[0]['segmentation'] == pA1['gt']['mask']['amodal']
    assert am[0]['segmentation'] != aA['p1']['segmentation']
    assert sum(len(json.loads(files[f'coco/amodal_{sp}.json'])['annotations']) for sp in ('train', 'val', 'test')) == 1

    # ---- 3) YOLO ----
    W, H = sa['image']['w'], sa['image']['h']
    for ds, nc in [('yolo-seg/person', 1), ('yolo-seg/parts', 20), ('yolo-det/person', 1), ('yolo-det/head', 1), ('yolo-det/hand', 1), ('yolo-det/eye', 1)]:
        y = files[ds + '/data.yaml'].decode(); assert f'nc: {nc}' in y and 'train: images/train' in y and ('val: images/val' in y) == (info['count']['images']['val'] > 0) and ('val: images/train' in y) == (info['count']['images']['val'] == 0), y
        has = [i for i in exported if not (ds == 'yolo-det/eye' and i == EYE_TODO)]   # 눈 상자를 안 본 그림은 눈 자료에서만 빠져요
        labs = sorted(n for n in files if n.startswith(ds + '/labels/')); assert labs == sorted(f'{ds}/labels/{split_of[i]}/{i}.txt' for i in has), (ds, labs)
        assert sorted(n for n in files if n.startswith(ds + '/images/')) == sorted(f'{ds}/images/{split_of[i]}/{i}.png' for i in has)
        for n in labs:
            for line in files[n].decode().splitlines():
                t = line.split(); c = int(t[0]); v = [float(q) for q in t[1:]]
                assert 0 <= c < nc and all(0 <= q <= 1 for q in v) and len(v) % 2 == 0 and (len(v) >= 6 if ds.startswith('yolo-seg') else len(v) == 4), (n, line[:80])
    assert files[f'yolo-seg/person/labels/{split_of[REM]}/{REM}.txt'] == b'' and files[f'yolo-seg/person/labels/{split_of[EMP]}/{EMP}.txt'] == b''   # 사람 없는 그림 = 빈 파일
    segA = files[f'yolo-seg/person/labels/{spA}/{A}.txt'].decode().splitlines(); assert len(segA) == 2   # 두 사람, 덩어리가 여럿이어도 한 줄씩
    if Image:
        for line, pid in zip(segA, ['p2', 'p1']):
            m = rle_decode(next(p for p in sa['persons'] if p['pid'] == pid)['gt']['mask']['visible']); c, ar = poly_ok(line, m, W, H); assert c > 0.9 and 0.8 < ar < 1.1, (pid, c, ar)
        prt = files[f'yolo-seg/parts/labels/{spA}/{A}.txt'].decode().splitlines(); assert sorted(int(l.split()[0]) for l in prt) == [0, 1, 3, 6]
        for line in prt:
            name = ['hair', 'head', 'neck', 'torso', 'x', 'x', 'hand_l'][int(line.split()[0])]; c, ar = poly_ok(line, rle_decode(pA1['gt']['parts'][name]['visible']), W, H); assert c > 0.9 and 0.7 < ar < 1.1, (name, c, ar)
    # 상자: 머리 = 머리카락+머리 부위, 손 = 손 부위, 눈 = 보이는 눈만
    def box_of(r):
        m = rle_decode(r); xs = [i % W for i, v in enumerate(m) if v]; ys = [i // W for i, v in enumerate(m) if v]; return min(xs), min(ys), max(xs) + 1, max(ys) + 1
    def line_box(l): _, cx, cy, w, h = map(float, l.split()); return (cx - w / 2) * W, (cy - h / 2) * H, (cx + w / 2) * W, (cy + h / 2) * H
    hb = files[f'yolo-det/head/labels/{spA}/{A}.txt'].decode().splitlines(); assert len(hb) == 1
    b1, b2 = box_of(pA1['gt']['parts']['hair']['visible']), box_of(pA1['gt']['parts']['head']['visible'])
    assert all(abs(a - b) < 0.01 for a, b in zip(line_box(hb[0]), (min(b1[0], b2[0]), min(b1[1], b2[1]), max(b1[2], b2[2]), max(b1[3], b2[3]))))
    hn = files[f'yolo-det/hand/labels/{spA}/{A}.txt'].decode().splitlines(); assert len(hn) == 1 and all(abs(a - b) < 0.01 for a, b in zip(line_box(hn[0]), box_of(pA1['gt']['parts']['hand_l']['visible'])))
    ey = files[f'yolo-det/eye/labels/{spA}/{A}.txt'].decode().splitlines(); assert len(ey) == 1 and all(abs(a - b) < 0.01 for a, b in zip(line_box(ey[0]), (50, 60, 62, 68)))
    assert len(files[f'yolo-det/person/labels/{spA}/{A}.txt'].decode().splitlines()) == 2
    if verify_image_label:
        root = os.path.join(D, 'ds'); os.makedirs(root, exist_ok=True)
        for n, b in files.items():
            if n.startswith('yolo-'): os.makedirs(os.path.dirname(os.path.join(root, n)), exist_ok=True); open(os.path.join(root, n), 'wb').write(b)
        nseg = 0
        for ds, nc in [('yolo-seg/person', 1), ('yolo-seg/parts', 20), ('yolo-det/person', 1), ('yolo-det/head', 1), ('yolo-det/hand', 1), ('yolo-det/eye', 1)]:
            data = check_det_dataset(os.path.join(root, ds, 'data.yaml')); assert data['nc'] == nc
            for n in files:
                if n.startswith(ds + '/images/'):
                    lb = os.path.join(root, n.replace('/images/', '/labels/')).rsplit('.', 1)[0] + '.txt'
                    r = verify_image_label((os.path.join(root, n), lb, '', False, nc, 0, 0, False))
                    assert r[0] is not None and r[8] == 0 and r[1] is not None, (n, r[-1])
                    if ds.startswith('yolo-seg'): nseg += len(r[3])
        assert nseg >= 10, nseg
        print('Ultralytics 자료 검사(check_det_dataset·verify_image_label)를 통과했어요: 윤곽 %d개' % nseg)
    # ---- 4) 표·정보·엔진 오류 ----
    kp = json.loads(files['kp133.json']); assert len(kp['names']) == 133 and kp['names'][91] == 'left_hand_root'
    assert json.loads(files['parts-v1.json'])['names'][19] == 'prop'
    ids = sorted(f"{i}:{allS[i]['revision']}" for i in exported); assert info['datasetHash'] == hashlib.sha256('\n'.join(ids).encode()).hexdigest()
    assert info['format'] == 'potato-ts-export/1' and info['sampleSchema'] == 'potato-ts/1' and info['taxonomy'] == 'parts-v1' and info['amodalFiles'] is True and '공개 배포' in info['license']
    assert info['count']['eyeSkipped'] == 1 and info['count']['eyeImages'] == len(exported) - 1 and info['options']['yoloImages'] is True
    assert info['count']['samples'] == len(exported) and info['count']['persons'] == 2 + len(others) and info['count']['parts']['hair'] == 1 and info['count']['amodal'] == 1 and info['count']['boxes']['eye'] >= 1
    assert set(info['models']) == {'isnet', 'person', 'pose', 'samE', 'samD', 'eye'} and sum(info['count']['images'].values()) == len(exported)
    iss = json.loads(files['engine-issues.json'])['items']; assert sorted((x['id'], x['code']) for x in iss) == sorted([(A, 'rig.weight'), (INR, 'rig.map')]) and iss[0]['text']
    rd = files['읽어보기.txt']; assert rd.startswith('﻿'.encode()) and b'\r\n' in rd

    # ---- 5) 결정성: 다시 내보내도 같고(만든 때만 빼고), 자료를 더해도 잠긴 나누기는 그대로 ----
    files2, _, _ = export(page, {'stamp': '20260101-000000', 'yoloImages': True})
    assert set(files2) == set(files) and all(files2[n] == files[n] for n in files if n != 'info.json')
    i2 = json.loads(files2['info.json']); i2['made'] = info['made']; assert i2 == info
    new = [P(page, "s => TSMK(s)", k) for k in range(30, 34)]
    for n_ in new: P(page, "id => TSGT(id, s => { s.review.checks = { count: true }; })", n_); P(page, "id => TSOK(id)", n_)
    for i in exported: assert P(page, "id => __potato.ts.data.get(id)", i)['split'] == allS[i]['split']
    files3, _, _ = export(page, {'stamp': '20260101-000001'})
    for i in exported: assert f"images/{split_of[i]}/{i}.png" in files3
    assert json.loads(files3['info.json'])['datasetHash'] != info['datasetHash']
    # 비슷한 그림 묶음에서 나누기가 다르면(손으로 바꿈) 나중에 확정한 쪽을 빼요
    other_set = next(x for x in ('train', 'val', 'test') if x != spA)
    P(page, "([id, s]) => __potato.ts.data.setSplit(id, s)", [A2, other_set])
    P(page, "id => TSGT(id, s => {})", A2); P(page, "id => TSOK(id)", A2)   # 다시 확정 → A2가 더 최근
    _, probs4, sk4 = export(page, {'stamp': '20260101-000002'})
    assert [x['id'] for x in sk4] == [A2] and '비슷한 그림 묶음' in sk4[0]['why'], sk4
    # '다른 그림이에요' → 묶음이 풀려요
    G = P(page, "([a, b]) => __potato.ts.data.markNotDup(a, b)", [A, A2]); assert G[A2]['group'] == A2 and G[A]['near'] == []
    assert P(page, "id => __potato.ts.data.get(id)", A2)['dup']['notDup'] == [A]
    _, _, sk5 = export(page, {'stamp': '20260101-000003'}); assert sk5 == []

    # ---- 6) JPG, YOLO 그림 사본 없이 (기본) ----
    files6, _, _ = export(page, {'stamp': '20260101-000004', 'fmt': 'jpg'})
    assert json.loads(files6['info.json'])['options']['yoloImages'] is False
    jp = [n for n in files6 if n.startswith('images/')]; assert jp and all(n.endswith('.jpg') and files6[n][:3] == b'\xff\xd8\xff' for n in jp)
    assert not any('/images/' in n for n in files6 if n.startswith('yolo-')) and '그림은 이 폴더에 없어요' in files6['yolo-seg/person/data.yaml'].decode()
    assert all(im['file_name'].endswith('.jpg') for sp in ('train', 'val', 'test') for im in json.loads(files6[f'coco/instances_{sp}.json'])['images'])
    # 확정이 하나도 없으면 막혀요
    assert P(page, "async () => { try { await __potato.ts.exp.build([], {}); return 'made'; } catch (e) { return e.code; } }") == 'empty'
    assert not errs, errs
    br.close()
print('통과')
