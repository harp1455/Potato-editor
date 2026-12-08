# -*- coding: utf-8 -*-
# 포테 스튜디오 리깅 학습 도구: 기본 모델과 내 모델을 같은 시험용(test) 그림으로 견줘요 (앱의 '내 리깅 모델 견주기'와 같은 규칙).
#
#   python bench.py --slot person --mine 결과/내-사람찾기.onnx            (기본 모델은 알아서 받아요)
#   python bench.py --slot pose --mine 결과/내-관절찾기.onnx --base 원본모델/dw-ll_ucoco_384.onnx
#   python bench.py --slot person --mine a.onnx --data data-20261207-101500   (자료 폴더를 고를 때. 기본은 가장 최근 것)
#
# 숫자가 포테 스튜디오 안에서 잰 것과 조금 다를 수 있어요(그림 줄이는 방법이 달라요). 다르면 앱이 기준이에요.
# 지표 (앱 tsbench.js와 같은 정의):
#   상자(person·eye·detP·detH·detN): AP50(점수 차례로 IoU ≥ 0.5 짝짓기, 101점 보간), 문턱 위 재현율·정밀도, 사람 수 맞힌 비율(사람만)
#   관절(pose, 정답 상자로 잘라서): OKS(COCO-WholeBody 시그마 133개), OKS AP(0.50~0.95 문턱 평균), 묶음별 PCK@0.05(상자 대각선),
#                                  좌우 바뀜 비율, 보이는 점·가려진 점(v=1)의 평균 오차(대각선 비율)
#   인물 윤곽(isnet): 전경 IoU(정답 = 사람 보이는 곳 합), 경계 F(3px)
import argparse
import hashlib
import json
import math
import sys
import time
import urllib.request
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

HERE = Path(__file__).resolve().parent
ORIG = HERE / '원본모델'
OUT = HERE / '결과'
HF = 'https://huggingface.co/'
# 포테 스튜디오의 기본 모델과 같은 원래 파일 (앱 팩은 가중치만 16비트로 줄인 것이라 숫자가 아주 조금 달라요)
BASE = {
    'person': ('deepghs/anime_person_detection/resolve/main/person_detect_v1.1_n/model.onnx', 'person_detect_v1.1_n.onnx'),
    'detP': ('deepghs/anime_person_detection/resolve/main/person_detect_v1.3_s/model.onnx', 'person_detect_v1.3_s.onnx'),
    'detH': ('deepghs/anime_head_detection/resolve/main/head_detect_v2.0_s/model.onnx', 'head_detect_v2.0_s.onnx'),
    'detN': ('deepghs/anime_hand_detection/resolve/main/hand_detect_v1.0_s/model.onnx', 'hand_detect_v1.0_s.onnx'),
    'eye': ('deepghs/anime_eye_detection/resolve/main/eye_detect_v1.0_n/model.onnx', 'eye_detect_v1.0_n.onnx'),
    'pose': ('yzd-v/DWPose/resolve/main/dw-ll_ucoco_384.onnx', 'dw-ll_ucoco_384.onnx'),
    'isnet': ('skytnt/anime-seg/resolve/main/isnetis.onnx', 'isnetis.onnx'),
}
# 앱의 문턱: rgYolo는 0.25 아래를 버리고, 캐릭터 움직이기는 사람 상자를 0.4부터 써요. detectBoxes는 종류마다
THR = {'person': 0.4, 'eye': 0.25, 'detP': 0.25, 'detH': 0.35, 'detN': 0.33}
DET_THR = {'detP': 0.25, 'detH': 0.35, 'detN': 0.33}
YOLO_DIR = {'person': 'person', 'detP': 'person', 'detH': 'head', 'detN': 'hand', 'eye': 'eye'}
SIGMAS = [0.026, 0.025, 0.025, 0.035, 0.035, 0.079, 0.079, 0.072, 0.072, 0.062, 0.062, 0.107, 0.107, 0.087, 0.087, 0.089, 0.089, 0.068, 0.066, 0.066,
          0.092, 0.094, 0.094, 0.042, 0.043, 0.044, 0.043, 0.040, 0.035, 0.031, 0.025, 0.020, 0.023, 0.029, 0.032, 0.037, 0.038, 0.043, 0.041, 0.045,
          0.013, 0.012, 0.011, 0.011, 0.012, 0.012, 0.011, 0.011, 0.013, 0.015, 0.009, 0.007, 0.007, 0.007, 0.012, 0.009, 0.008, 0.016, 0.010, 0.017,
          0.011, 0.009, 0.011, 0.009, 0.007, 0.013, 0.008, 0.011, 0.012, 0.010, 0.034, 0.008, 0.008, 0.009, 0.008, 0.008, 0.007, 0.010, 0.008, 0.009,
          0.009, 0.009, 0.007, 0.007, 0.008, 0.011, 0.008, 0.008, 0.008, 0.01, 0.008, 0.029, 0.022, 0.035, 0.037, 0.047, 0.026, 0.025, 0.024, 0.035,
          0.018, 0.024, 0.022, 0.026, 0.017, 0.021, 0.021, 0.032, 0.02, 0.019, 0.022, 0.031, 0.029, 0.022, 0.035, 0.037, 0.047, 0.026, 0.025, 0.024,
          0.035, 0.018, 0.024, 0.022, 0.026, 0.017, 0.021, 0.021, 0.032, 0.02, 0.019, 0.022, 0.031]   # mmpose 1.3.2 configs/_base_/datasets/coco_wholebody.py
GROUPS = {'body': (0, 16), 'foot': (17, 22), 'face': (23, 90), 'lhand': (91, 111), 'rhand': (112, 132)}
GROUP_KO = {'body': '몸', 'foot': '발', 'face': '얼굴', 'lhand': '왼손', 'rhand': '오른손'}


def say(*a):
    print(*a, flush=True)


# ---- 자료 ----
def rle_decode(r):
    """COCO 압축 RLE → [h, w] 0/1 (numpy)"""
    import numpy as np
    s, cnts, p = r['counts'], [], 0
    while p < len(s):
        x, k, more = 0, 0, True
        while more:
            c = ord(s[p]) - 48
            x |= (c & 0x1f) << (5 * k)
            more = bool(c & 0x20)
            p += 1
            k += 1
            if not more and (c & 0x10):
                x |= -1 << (5 * k)
        if len(cnts) > 2:
            x += cnts[-2]
        cnts.append(x)
    h, w = r['size']
    vals = np.zeros(len(cnts), np.uint8)
    vals[1::2] = 1
    flat = np.repeat(vals, cnts)[: h * w]
    flat = np.pad(flat, (0, h * w - len(flat)))
    return flat.reshape(w, h).T   # 열 우선


def flip_of():
    f = list(range(133))
    pairs = [(1, 2), (3, 4), (5, 6), (7, 8), (9, 10), (11, 12), (13, 14), (15, 16), (17, 20), (18, 21), (19, 22)]
    face = [(i, 16 - i) for i in range(8)] + [(17, 26), (18, 25), (19, 24), (20, 23), (21, 22), (31, 35), (32, 34), (36, 45), (37, 44), (38, 43), (39, 42), (40, 47), (41, 46),
                                               (48, 54), (49, 53), (50, 52), (55, 59), (56, 58), (60, 64), (61, 63), (65, 67)]
    pairs += [(a + 23, b + 23) for a, b in face] + [(91 + i, 112 + i) for i in range(21)]
    for a, b in pairs:
        f[a], f[b] = b, a
    return f


FLIP = flip_of()


def newest_data(root):
    ds = sorted(p for p in Path(root).glob('**/data-*') if (p / 'info.json').exists() and (p / 'coco').exists())
    return ds[-1] if ds else None


def load_test(data):
    """시험용(test) 그림 → [{id, rev, file, w, h, persons: [{bbox, area, mask(rle), kp(133×3)}], boxes: {폴더: [[x,y,w,h]] 또는 None}}]"""
    data = Path(data)
    wb = json.loads((data / 'coco' / 'coco_wholebody_test.json').read_text(encoding='utf-8'))
    anns = {}
    for a in wb['annotations']:
        anns.setdefault(a['image_id'], []).append(a)
    items = []
    for im in wb['images']:
        W, H = im['width'], im['height']
        ps = []
        for a in anns.get(im['id'], []):
            kp = []
            for key in ('keypoints', 'foot_kpts', 'face_kpts', 'lefthand_kpts', 'righthand_kpts'):
                v = a[key]
                kp += [v[i:i + 3] for i in range(0, len(v), 3)]
            ps.append(dict(bbox=a['bbox'], area=a['area'], mask=a['segmentation'], kp=kp))
        boxes = {}
        for d in set(YOLO_DIR.values()):
            lab = data / 'yolo-det' / d / 'labels' / 'test' / (Path(im['file_name']).stem + '.txt')
            if not lab.exists():
                boxes[d] = None   # 이 그림은 이 종류의 정답이 없어요 (예: 눈을 '다 봤어요' 안 한 그림)
                continue
            bs = []
            for line in lab.read_text(encoding='utf-8').split('\n'):
                t = line.split()
                if len(t) == 5:
                    cx, cy, w, h = (float(v) for v in t[1:])
                    bs.append([(cx - w / 2) * W, (cy - h / 2) * H, w * W, h * H])
            boxes[d] = bs
        items.append(dict(id=im.get('potato_id', str(im['id'])), rev=im.get('potato_revision', 1), file=data / 'images' / 'test' / im['file_name'], w=W, h=H, persons=ps, boxes=boxes))
    return items


def dataset_hash(items):
    return hashlib.sha256('\n'.join(sorted(f"{it['id']}:{it['rev']}" for it in items)).encode()).hexdigest()


# ---- 앱과 같은 전처리·후처리 ----
def rgb(path):
    from PIL import Image
    im = Image.open(path)
    if im.mode != 'RGB':
        bg = Image.new('RGB', im.size, (255, 255, 255))
        bg.paste(im, mask=im.convert('RGBA').split()[3])
        im = bg
    return im


def draw_into(im, sx, sy, sw, sh, dw, dh, cw, ch, dx=0, dy=0, fill=(0, 0, 0)):
    """캔버스 drawImage(im, sx, sy, sw, sh, dx, dy, dw, dh)처럼: 원본의 (sx,sy,sw,sh)를 dw×dh로 줄여 (dx,dy)에 그려요. 원본 밖은 fill"""
    from PIL import Image
    c = Image.new('RGB', (cw, ch), fill)
    x0, y0, x1, y1 = max(0, sx), max(0, sy), min(im.width, sx + sw), min(im.height, sy + sh)
    if x1 <= x0 or y1 <= y0:
        return c
    kx, ky = dw / sw, dh / sh
    tx0, ty0 = dx + (x0 - sx) * kx, dy + (y0 - sy) * ky
    tw, th = max(1, round((x1 - x0) * kx)), max(1, round((y1 - y0) * ky))
    part = im.resize((tw, th), Image.LANCZOS, box=(x0, y0, x1, y1))
    c.paste(part, (round(tx0), round(ty0)))
    return c


def chw01(c):
    import numpy as np
    return np.ascontiguousarray(np.asarray(c, np.float32).transpose(2, 0, 1)[None] / 255.0)


def run_yolo1(sess, im, box):
    """rgYolo: 상자 안을 긴 쪽 640으로, 32배수 회색(114) 바탕, 첫 출력 [1,5,A], 점수 < 0.25 버림, 겹침(작은 쪽의 40%) 빼기, 6개까지"""
    W, H = im.width, im.height
    bx = min(max(math.floor(box[0]), 0), W - 2)
    by = min(max(math.floor(box[1]), 0), H - 2)
    bw = min(max(round(box[2]), 2), W - bx)
    bh = min(max(round(box[3]), 2), H - by)
    r = 640 / max(bw, bh)
    w, h = max(1, round(bw * r)), max(1, round(bh * r))
    w32, h32 = math.ceil(w / 32) * 32, math.ceil(h / 32) * 32
    c = draw_into(im, bx, by, bw, bh, w, h, w32, h32, fill=(114, 114, 114))
    y = sess.run(None, {sess.get_inputs()[0].name: chw01(c)})[0][0]
    out = []
    for i in range(y.shape[1]):
        s = float(y[4, i])
        if s < 0.25:
            continue
        ww, hh = y[2, i] / r, y[3, i] / r
        out.append([y[0, i] / r - ww / 2 + bx, y[1, i] / r - hh / 2 + by, ww, hh, s])
    out.sort(key=lambda b: -b[4])
    keep = []
    for b in out:
        if all(max(0, min(b[0] + b[2], k[0] + k[2]) - max(b[0], k[0])) * max(0, min(b[1] + b[3], k[1] + k[3]) - max(b[1], k[1])) < 0.4 * min(b[2] * b[3], k[2] * k[3]) for k in keep):
            keep.append(b)
        if len(keep) >= 6:
            break
    return keep


def iou(a, b):   # [x, y, w, h]
    iw = max(0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]))
    ih = max(0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
    it = iw * ih
    return it / (a[2] * a[3] + b[2] * b[3] - it + 1e-6)


def run_det(sess, im, slot):
    """detectBoxes: 긴 쪽 ≤ 640, 가로세로 따로 32배수로 늘려서(비율 안 지킴), output0, 종류별 문턱, NMS 0.5, 12개까지"""
    W, H = im.width, im.height
    r = min(1, 640 / W, 640 / H)
    nw, nh = math.ceil(W * r / 32) * 32, math.ceil(H * r / 32) * 32
    c = draw_into(im, 0, 0, W, H, nw, nh, nw, nh)
    o = dict(zip([x.name for x in sess.get_outputs()], sess.run(None, {'images': chw01(c)})))['output0'][0]
    sx, sy, thr, cand = W / nw, H / nh, DET_THR[slot], []
    if o.shape[1] == 6:
        for v in o:
            if v[4] > thr:
                cand.append([v[0] * sx, v[1] * sy, (v[2] - v[0]) * sx, (v[3] - v[1]) * sy, float(v[4])])
    else:
        for i in range(o.shape[1]):
            s = float(o[4:, i].max())
            if s <= thr:
                continue
            cx, cy, w, h = o[0, i], o[1, i], o[2, i], o[3, i]
            cand.append([(cx - w / 2) * sx, (cy - h / 2) * sy, w * sx, h * sy, s])
    cand.sort(key=lambda b: -b[4])
    keep = []
    for b in cand:
        if all(iou(b, k) < 0.5 for k in keep):
            keep.append(b)
        if len(keep) >= 12:
            break
    out = []
    for b in keep:
        x0, y0, x1, y1 = max(0, b[0]), max(0, b[1]), min(W, b[0] + b[2]), min(H, b[1] + b[3])
        out.append([x0, y0, x1 - x0, y1 - y0, b[4]])
    return out


def pose_crop(box):
    """rgPoseRun: 상자를 1.25배, 288:384로 맞춤 → (cx, cy, bw, bh)"""
    IW, IH = 288, 384
    cx, cy, bw, bh = box[0] + box[2] / 2, box[1] + box[3] / 2, box[2] * 1.25, box[3] * 1.25
    if bw / bh > IW / IH:
        bh = bw * IH / IW
    else:
        bw = bh * IW / IH
    return cx, cy, bw, bh


def pose_input(im, box):
    import numpy as np
    IW, IH = 288, 384
    cx, cy, bw, bh = pose_crop(box)
    c = draw_into(im, cx - bw / 2, cy - bh / 2, bw, bh, IW, IH, IW, IH)
    x = (np.asarray(c, np.float32) - np.array([123.675, 116.28, 103.53], np.float32)) / np.array([58.395, 57.12, 57.375], np.float32)
    return np.ascontiguousarray(x.transpose(2, 0, 1)[None]), (cx, cy, bw, bh)


def pose_decode(sx, sy, crop):
    IW, IH = 288, 384
    cx, cy, bw, bh = crop
    ix, iy = sx.argmax(-1), sy.argmax(-1)
    vx, vy = sx.max(-1), sy.max(-1)
    return [[ix[k] / 2 * bw / IW + cx - bw / 2, iy[k] / 2 * bh / IH + cy - bh / 2, float(min(vx[k], vy[k]))] for k in range(len(ix))]


def run_pose(sess, im, box):
    x, crop = pose_input(im, box)
    o = dict(zip([q.name for q in sess.get_outputs()], sess.run(None, {'input': x})))
    return pose_decode(o['simcc_x'][0], o['simcc_y'][0], crop)


def run_isnet(sess, im):
    """charMask: 1024 안에 비율 그대로 가운데, 검정 바탕, 0~1 → 그림 크기 알파 (12 아래 0, 243 위 255) → > 127"""
    import numpy as np
    from PIL import Image
    W, H, S = im.width, im.height, 1024
    r = S / max(W, H)
    w, h = max(1, round(W * r)), max(1, round(H * r))
    px, py = (S - w) >> 1, (S - h) >> 1
    c = draw_into(im, 0, 0, W, H, w, h, S, S, px, py)
    o = sess.run(None, {sess.get_inputs()[0].name: chw01(c)})[0][0, 0]
    a = np.clip(o[py:py + h, px:px + w], 0, 1) * 255
    a = np.where(a < 12, 0, np.where(a > 243, 255, a)).astype(np.uint8)
    return np.asarray(Image.fromarray(a).resize((W, H), Image.BILINEAR)) > 127


# ---- 지표 (앱 tsbench.js와 같아요) ----
def ap50(preds, n_gt):
    """preds = [(점수, 맞음)] 모든 그림 합친 것. COCO처럼 101점 보간"""
    if not n_gt:
        return None
    preds = sorted(preds, key=lambda p: -p[0])
    tp = fp = 0
    rec, prec = [], []
    for _, ok in preds:
        tp += ok
        fp += not ok
        rec.append(tp / n_gt)
        prec.append(tp / (tp + fp))
    for i in range(len(prec) - 2, -1, -1):
        prec[i] = max(prec[i], prec[i + 1])
    s, j = 0.0, 0
    for k in range(101):
        r = k / 100
        while j < len(rec) and rec[j] < r - 1e-12:
            j += 1
        s += prec[j] if j < len(rec) else 0
    return s / 101


def match(pred, gt):
    """점수 차례로 IoU ≥ 0.5인 남은 정답 중 가장 많이 겹치는 것과 짝 → [(점수, 맞음)]"""
    used, out = set(), []
    for p in sorted(pred, key=lambda b: -b[4]):
        best, bi = 0.5, -1
        for j, g in enumerate(gt):
            if j in used:
                continue
            v = iou(p, g)
            if v >= best:
                best, bi = v, j
        if bi >= 0:
            used.add(bi)
        out.append((p[4], bi >= 0))
    return out


def det_metrics(per, thr):
    """per = [(pred, gt)] → AP50, 재현율·정밀도(문턱 위), 수 맞힘. 그림마다 F1도"""
    allp, ngt, tp, npred, cnt_ok, per_img = [], 0, 0, 0, 0, []
    for pred, gt in per:
        m = match(pred, gt)
        allp += m
        ngt += len(gt)
        hi = [ok for s, ok in m if s >= thr]
        tp += sum(hi)
        npred += len(hi)
        cnt_ok += len(hi) == len(gt)
        r = sum(hi) / len(gt) if gt else (1.0 if not hi else 0.0)
        p = sum(hi) / len(hi) if hi else (1.0 if not gt else 0.0)
        per_img.append(round(2 * p * r / (p + r), 4) if p + r else 0.0)
    return dict(ap50=ap50(allp, ngt), recall=tp / ngt if ngt else None, precision=tp / npred if npred else None, count=cnt_ok / len(per) if per else None, images=len(per), gt=ngt), per_img


def oks(pred, gt, area):
    s, n = 0.0, 0
    for i, (x, y, v) in enumerate(gt):
        if v <= 0:
            continue
        d2 = (pred[i][0] - x) ** 2 + (pred[i][1] - y) ** 2
        s += math.exp(-d2 / (2 * (area + 1e-9) * (2 * SIGMAS[i]) ** 2))
        n += 1
    return s / n if n else None


def pose_metrics(rows):
    """rows = [(pred 133×3, gt 133×3, area, bbox)] → OKS, OKS AP, 묶음별 PCK@0.05, 좌우 바뀜, 오차"""
    oks_l, pck = [], {g: [0, 0] for g in GROUPS}
    sw = [0, 0]
    ev, eo = [], []
    for pred, gt, area, bb in rows:
        o = oks(pred, gt, area)
        if o is None:
            continue
        oks_l.append(o)
        dg = math.hypot(bb[2], bb[3]) or 1
        for g, (a, b) in GROUPS.items():
            for i in range(a, b + 1):
                if gt[i][2] > 0:
                    d = math.hypot(pred[i][0] - gt[i][0], pred[i][1] - gt[i][1])
                    pck[g][0] += d <= 0.05 * dg
                    pck[g][1] += 1
        for i, (x, y, v) in enumerate(gt):
            if v <= 0:
                continue
            d0 = math.hypot(pred[i][0] - x, pred[i][1] - y)
            (ev if v == 2 else eo).append(d0 / dg)
            if FLIP[i] != i:
                d1 = math.hypot(pred[FLIP[i]][0] - x, pred[FLIP[i]][1] - y)
                sw[0] += d1 + 0.02 * dg < d0
                sw[1] += 1
    th = [0.5 + 0.05 * k for k in range(10)]
    return dict(persons=len(oks_l), oks=sum(oks_l) / len(oks_l) if oks_l else None,
                oks_ap=sum(sum(o >= t for o in oks_l) / len(oks_l) for t in th) / len(th) if oks_l else None,
                pck={g: (c / n if n else None) for g, (c, n) in pck.items()}, lr_swap=sw[0] / sw[1] if sw[1] else None,
                err_visible=sum(ev) / len(ev) if ev else None, err_occluded=sum(eo) / len(eo) if eo else None), oks_l


def boundary(m):
    import numpy as np
    p = np.pad(m, 1)
    inner = p[1:-1, 1:-1] & p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
    return m & ~inner


def dilate(m, r):
    import numpy as np
    out = m.copy()
    for ax in (0, 1):
        acc = out.copy()
        for k in range(1, r + 1):
            acc |= np.roll(out, k, ax) | np.roll(out, -k, ax)
        out = acc
    return out


def mask_metrics(pairs):
    """pairs = [(pred bool, gt bool)] → 전경 IoU 평균, 경계 F(3px) 평균"""
    ious, fs = [], []
    for p, g in pairs:
        u = (p | g).sum()
        ious.append(float((p & g).sum() / u) if u else 1.0)
        bp, bg = boundary(p), boundary(g)
        if not bp.any() and not bg.any():
            fs.append(1.0)
            continue
        pr = float((bp & dilate(bg, 3)).sum() / bp.sum()) if bp.any() else 0.0
        rc = float((bg & dilate(bp, 3)).sum() / bg.sum()) if bg.any() else 0.0
        fs.append(2 * pr * rc / (pr + rc) if pr + rc else 0.0)
    return dict(iou=sum(ious) / len(ious) if ious else None, boundary_f=sum(fs) / len(fs) if fs else None, images=len(pairs)), ious


# ---- 한 모델 재기 ----
def evaluate(slot, onnx_path, items, say_=say):
    import onnxruntime as ort
    sess = ort.InferenceSession(str(onnx_path), providers=['CPUExecutionProvider'])
    if slot in YOLO_DIR:
        d, per, ids = YOLO_DIR[slot], [], []
        for n, it in enumerate(items):
            gt = it['boxes'].get(d)
            if gt is None:
                continue
            im = rgb(it['file'])
            if slot == 'eye':   # 눈은 사람 상자 안에서 찾아요 (캐릭터 움직이기처럼). 사람마다 찾은 것을 모아요
                pred = []
                for p in it['persons']:
                    pred += run_yolo1(sess, im, p['bbox'])
            elif slot == 'person':
                pred = run_yolo1(sess, im, [0, 0, it['w'], it['h']])
            else:
                pred = run_det(sess, im, slot)
            per.append((pred, gt))
            ids.append(it['id'])
            say_(f'  {n + 1}/{len(items)}')
        m, per_img = det_metrics(per, THR[slot])
        return m, dict(zip(ids, per_img))
    if slot == 'pose':
        rows, ids = [], []
        for n, it in enumerate(items):
            im = rgb(it['file'])
            for p in it['persons']:
                if not any(v > 0 for _, _, v in p['kp']):
                    continue
                rows.append((run_pose(sess, im, p['bbox']), p['kp'], p['area'], p['bbox']))
                ids.append(it['id'])
            say_(f'  {n + 1}/{len(items)}')
        m, ol = pose_metrics(rows)
        per = {}
        for i, o in zip(ids, ol):
            per.setdefault(i, []).append(o)
        return m, {k: round(sum(v) / len(v), 4) for k, v in per.items()}
    if slot == 'isnet':
        import numpy as np
        pairs, ids = [], []
        for n, it in enumerate(items):
            g = np.zeros((it['h'], it['w']), bool)
            for p in it['persons']:
                g |= rle_decode(p['mask']).astype(bool)
            pairs.append((run_isnet(sess, rgb(it['file'])), g))
            ids.append(it['id'])
            say_(f'  {n + 1}/{len(items)}')
        m, ious = mask_metrics(pairs)
        return m, dict(zip(ids, [round(v, 4) for v in ious]))
    raise SystemExit(f'{slot} 자리는 파이썬 견주기가 없어요. 포테 스튜디오 안에서 견줘 주세요.')


def fetch_base(slot):
    url, name = BASE[slot]
    to = ORIG / name
    if not to.exists():
        ORIG.mkdir(parents=True, exist_ok=True)
        say(f'기본 모델을 받아요: {name}')
        req = urllib.request.Request(HF + url, headers={'User-Agent': 'potato-editor-rigkit'})
        with urllib.request.urlopen(req, timeout=120) as r, open(str(to) + '.part', 'wb') as f:
            while True:
                b = r.read(1 << 20)
                if not b:
                    break
                f.write(b)
        Path(str(to) + '.part').replace(to)
    return to


def fmt(v, pct=True):
    return '-' if v is None else (f'{v * 100:.1f}' if pct else f'{v:.3f}')


def table(slot, a, b):
    rows = []
    if slot in YOLO_DIR:
        keys = [('ap50', '상자 AP50'), ('recall', '재현율 (놓치지 않은 비율)'), ('precision', '정밀도 (맞게 찾은 비율)')] + ([('count', '사람 수 맞힌 그림')] if slot in ('person', 'detP') else [])
    elif slot == 'pose':
        keys = [('oks', 'OKS 평균'), ('oks_ap', 'OKS AP (0.50~0.95)')] + [(('pck', g), f'PCK@0.05 {GROUP_KO[g]}') for g in GROUPS] + [('lr_swap', '좌우 바뀜 (낮을수록 좋아요)'), ('err_visible', '보이는 점 오차 (낮을수록)'), ('err_occluded', '가려진 점 오차 (낮을수록)')]
    else:
        keys = [('iou', '전경 IoU'), ('boundary_f', '경계 F (3px)')]
    get = lambda m, k: m[k[0]][k[1]] if isinstance(k, tuple) else m[k]
    for k, t in keys:
        x, y = get(a, k), get(b, k)
        d = '-' if x is None or y is None else f'{(y - x) * 100:+.1f}'
        rows.append(f'  {t:<28} 기본 {fmt(x):>6}   내 모델 {fmt(y):>6}   차이 {d}')
    return '\n'.join(rows)


def main():
    ap = argparse.ArgumentParser(description='포테 스튜디오 리깅 모델 견주기 (시험용 그림)')
    ap.add_argument('--slot', required=True, choices=['person', 'eye', 'detP', 'detH', 'detN', 'pose', 'isnet'])
    ap.add_argument('--mine', required=True, help='내 모델 .onnx')
    ap.add_argument('--base', help='기본 모델 .onnx (없으면 받아요)')
    ap.add_argument('--data', help='자료 폴더 (data-…). 없으면 가장 최근 것')
    a = ap.parse_args()
    data = Path(a.data) if a.data else newest_data(HERE)
    if not data or not (data / 'coco' / 'coco_wholebody_test.json').exists():
        say('시험용 자료가 없어요. 포테 스튜디오에서 내보낸 data- 폴더를 이 폴더에 넣어 주세요.')
        return 1
    items = load_test(data)
    if not items:
        say('시험용(test) 그림이 없어요. 확정한 샘플이 늘면 저절로 생겨요(약 15%).')
        return 1
    dh = dataset_hash(items)
    base = Path(a.base) if a.base else fetch_base(a.slot)
    say(f'시험용 그림 {len(items)}장 (자료 지문 {dh[:12]}) · 자리 {a.slot}')
    say('기본 모델로 재는 중...')
    mb, pb = evaluate(a.slot, base, items, say_=lambda *_: None)
    say('내 모델로 재는 중...')
    mm, pm = evaluate(a.slot, a.mine, items, say_=lambda *_: None)
    say(table(a.slot, mb, mm))
    worst = sorted(((pm.get(k, 0) - v, k) for k, v in pb.items() if k in pm), key=lambda t: t[0])[:10]
    if worst and worst[0][0] < 0:
        say('가장 나빠진 그림: ' + ', '.join(f'{k} ({d * 100:+.1f})' for d, k in worst if d < 0))
    OUT.mkdir(parents=True, exist_ok=True)
    rec = dict(format='potato-bench/1', made=time.strftime('%Y-%m-%dT%H:%M:%S'), datasetHash=dh, data=data.name, slot=a.slot, base=dict(file=Path(base).name), mine=dict(file=Path(a.mine).name),
               metrics=dict(base=mb, mine=mm), perSample=[dict(id=k, base=pb[k], mine=pm.get(k)) for k in sorted(pb)], note='앱 안에서 잰 숫자가 기준이에요 (그림 줄이는 방법이 조금 달라요).')
    f = OUT / f"견주기-{a.slot}-{time.strftime('%Y%m%d-%H%M%S')}.json"
    f.write_text(json.dumps(rec, ensure_ascii=False, indent=1), encoding='utf-8')
    say(f'기록: {f}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
