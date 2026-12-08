# -*- coding: utf-8 -*-
# 포테 스튜디오 리깅 학습 도구: 가르친 모델을 포테 스튜디오가 원래 모델과 똑같이 읽는 .onnx로 내보내고, 넣기 전에 앱과 같은 검사를 해요.
#
#   python export_onnx.py --check 결과/내-사람찾기.onnx --slot person     (앱의 '내 리깅 모델 넣기'와 같은 검사)
#   python export_onnx.py --pose 작업/기록/pose/best.pt --out 결과/내-관절찾기.onnx
#   python export_onnx.py --yolo 작업/기록/person/weights/best.pt --slot person --out 결과/내-사람찾기.onnx
#
# 자리(slot)는 포테 스튜디오의 모델 자리 이름이에요:
#   person = 사람 찾기(캐릭터 움직이기), eye = 눈 찾기, detP / detH / detN = 사람·머리·손 찾기(사람별로 나누기),
#   pose = 관절 점 133개 찾기, isnet = 인물 윤곽, people = 인물별 나누기, samD = 윤곽 따기 디코더(실험)
import argparse
import hashlib
import json
import sys
import time
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

PROBE = (1, 3, 320, 416)    # 길쭉한 크기: 크기가 고정된 모델이면 여기서 걸려요 (포테 스튜디오는 그림 비율대로 넣어요)
ANCH = 40 * 52 + 20 * 26 + 10 * 13
MAX_OPSET = 20              # 포테 스튜디오의 AI 실행 도구(onnxruntime-web 1.31)가 여는 판
SLOTS = {
    'person': dict(kind='yolo1', names=['person'], label='사람 찾기 (캐릭터 움직이기)'),
    'eye': dict(kind='yolo1', names=['eye'], label='눈 찾기'),
    'detP': dict(kind='det', names=['person'], label='사람 찾기 (사람별로 나누기)'),
    'detH': dict(kind='det', names=['head'], label='머리 찾기'),
    'detN': dict(kind='det', names=['hand'], label='손 찾기'),
    'pose': dict(kind='pose', label='관절 점 찾기 (133점)'),
    'isnet': dict(kind='isnet', label='인물 윤곽'),
    'people': dict(kind='people', label='인물별 나누기'),
    'samD': dict(kind='samD', label='윤곽 따기 디코더 (실험)'),
}


class Bad(ValueError):
    pass


def names_of(s):
    import re
    out = {}
    for m in re.finditer(r"(\d+)\s*:\s*['\"]([^'\"]*)['\"]", str(s or '')):
        out[int(m.group(1))] = m.group(2)
    return [out[k] for k in sorted(out)]


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()


def meta_of(path):
    try:
        import onnx
        m = onnx.load(str(path), load_external_data=False)
        return {p.key: p.value for p in m.metadata_props}, max([o.version for o in m.opset_import if o.domain in ('', 'ai.onnx')] or [0])
    except ImportError:
        return {}, 0


def add_meta(path, extra):
    """ONNX 머리에 포테 스튜디오가 읽는 정보(metadata_props)를 더해요: potato_slot, names, imgsz, dataset_hash, base_sha256, trained_at"""
    import onnx
    m = onnx.load(str(path))
    have = {p.key: p for p in m.metadata_props}
    for k, v in extra.items():
        if v is None:
            continue
        if k in have:
            have[k].value = str(v)
        else:
            p = m.metadata_props.add()
            p.key, p.value = k, str(v)
    onnx.save(m, str(path))


def check(path, slot):
    """포테 스튜디오의 판정과 같은 규칙. 맞으면 {slot, outputs, meta}, 아니면 Bad(우리말 오류)"""
    import numpy as np
    import onnxruntime as ort
    if slot not in SLOTS:
        raise Bad(f'모르는 자리예요: {slot}')
    S = SLOTS[slot]
    meta, opset = meta_of(path)
    if opset and opset > MAX_OPSET:
        raise Bad(f'opset {opset}은 포테 스튜디오가 열 수 없어요 ({MAX_OPSET} 이하로 내보내 주세요).')
    if meta.get('potato_slot') and meta['potato_slot'] != slot:
        raise Bad(f"이 모델은 '{SLOTS.get(meta['potato_slot'], {}).get('label', meta['potato_slot'])}' 자리용이에요.")
    try:
        s = ort.InferenceSession(str(path), providers=['CPUExecutionProvider'])
    except Exception as e:
        raise Bad(f'이 모델을 열지 못했어요. ({str(e)[:120]})')
    ins = [i.name for i in s.get_inputs()]
    outs_n = [o.name for o in s.get_outputs()]
    for i in s.get_inputs():
        if i.type != 'tensor(float)' and not (slot == 'samD'):
            raise Bad(f'입력이 float32가 아니에요 ({i.name}: {i.type}).')

    def run(feeds):
        try:
            r = s.run(None, feeds)
        except Exception as e:
            m = str(e)
            if any(w in m.lower() for w in ('dimension', 'shape', 'index: 2', 'index: 3')):
                raise Bad('그림 크기가 고정된 모델이에요. 크기를 바꿀 수 있게(dynamic) 다시 내보내 주세요. (' + m[:80] + ')')
            raise Bad('이 모델을 돌리지 못했어요. (' + m[:120] + ')')
        return {n: list(v.shape) for n, v in zip(outs_n, r)}

    full = lambda shape: np.full(shape, 0.45, np.float32)
    names = names_of(meta.get('names'))
    want_names = S.get('names')
    if S['kind'] in ('yolo1', 'det'):
        if S['kind'] == 'det' and ins[0] != 'images':
            raise Bad(f'입력 이름이 images가 아니에요 ({ins[0]}).')
        o = run({ins[0]: full(PROBE)})
        first = o['output0'] if (S['kind'] == 'det' and 'output0' in o) else o[outs_n[0]]
        if S['kind'] == 'det' and 'output0' not in o:
            raise Bad('결과 이름 output0이 없어요.')
        ok = len(first) == 3 and first[2] == ANCH and first[1] == 4 + len(want_names)
        if S['kind'] == 'det' and len(first) == 3 and first[2] == 6:
            ok = True   # 끝까지 다 해 주는 모델 [1,N,6]도 이 자리는 읽어요
        if not ok:
            if len(first) == 3 and first[2] != ANCH:
                raise Bad('결과 모양이 달라요. NMS를 넣었거나(end2end) 다른 방식으로 내보낸 모델이에요. (' + '×'.join(map(str, first)) + ')')
            raise Bad(f'이 자리는 종류가 {len(want_names)}가지({", ".join(want_names)})여야 해요. 이 모델은 {first[1] - 4}가지예요.')
        if names and names != want_names:
            raise Bad(f'이름이 달라요 ({", ".join(names)}). {", ".join(want_names)} 모델이어야 해요.')
    elif S['kind'] == 'pose':
        if ins[0] != 'input':
            raise Bad(f'입력 이름이 input이 아니에요 ({ins[0]}).')
        o = run({'input': full((1, 3, 384, 288))})
        if o.get('simcc_x') != [1, 133, 576] or o.get('simcc_y') != [1, 133, 768]:
            raise Bad('관절 점 모델은 결과가 simcc_x [1,133,576], simcc_y [1,133,768]이어야 해요. (' + json.dumps(o) + ')')
    elif S['kind'] == 'isnet':
        o = run({ins[0]: full((1, 3, 1024, 1024))})
        if o[outs_n[0]] != [1, 1, 1024, 1024]:
            raise Bad('인물 윤곽 모델은 결과가 [1,1,1024,1024]여야 해요. (' + json.dumps(o) + ')')
    elif S['kind'] == 'people':
        if ins[0] != 'image':
            raise Bad(f'입력 이름이 image가 아니에요 ({ins[0]}).')
        o = run({'image': full((1, 3, 640, 640))})
        need = ['scores', 'boxes', 'kernels', 'mask_feat']
        if any(k not in o for k in need) or o['kernels'][-1] != 169 or o['mask_feat'] != [1, 8, 80, 80]:
            raise Bad('인물별 나누기 모델은 결과가 scores·boxes·kernels(…×169)·mask_feat [1,8,80,80]이어야 해요. (' + json.dumps(o) + ')')
    elif S['kind'] == 'samD':
        feeds = {'image_embeddings': full((1, 256, 64, 64)), 'point_coords': np.array([[[100, 120], [0, 0]]], np.float32),
                 'point_labels': np.array([[1, -1]], np.float32), 'mask_input': np.zeros((1, 1, 256, 256), np.float32),
                 'has_mask_input': np.zeros((1,), np.float32), 'orig_im_size': np.array([512, 768], np.float32)}
        if any(k not in ins for k in feeds):
            raise Bad('윤곽 따기 디코더의 입력 이름이 달라요 (' + ', '.join(ins) + ').')
        o = run(feeds)
        if 'masks' not in o or 'iou_predictions' not in o or o['iou_predictions'] != [1, 4] or o['masks'][:2] != [1, 4]:
            raise Bad('윤곽 따기 디코더는 후보 4개(masks [1,4,…], iou_predictions [1,4])를 내야 해요. (' + json.dumps(o) + ')')
    return dict(slot=slot, inputs=ins, outputs=outs_n, meta=meta)


# ---- 내보내기 ----
def export_yolo(pt, slot, out, extra=None):
    """Ultralytics 모델 → 원래 deepghs 파일과 같은 모양: 입력 'images' [1,3,높이,너비](크기 자유), 출력 [1,5,A], NMS 없음, opset 14"""
    from ultralytics import YOLO
    import shutil
    f = YOLO(str(pt)).export(format='onnx', imgsz=640, dynamic=True, simplify=True, opset=14, batch=1, device='cpu', nms=False)
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(f, out)
    add_meta(out, {'potato_slot': slot, 'trained_at': time.strftime('%Y-%m-%dT%H:%M:%S'), **(extra or {})})
    return check(out, slot)


def export_pose(pt, out, extra=None):
    """우리 형식(.pt, potato_pose의 state_dict) 또는 원래 DWPose .pth → 입력 'input' [N,3,384,288], 출력 simcc_x·simcc_y, opset 17"""
    import torch
    import potato_pose as PP
    m = PP.load(pt).eval()
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    x = torch.zeros(1, 3, PP.IN_H, PP.IN_W)
    kw = dict(input_names=['input'], output_names=['simcc_x', 'simcc_y'], dynamic_axes={'input': {0: 'batch'}, 'simcc_x': {0: 'batch'}, 'simcc_y': {0: 'batch'}}, opset_version=17, do_constant_folding=True)
    try:
        torch.onnx.export(m, x, str(out), dynamo=False, **kw)
    except TypeError:   # 옛 PyTorch에는 dynamo 인자가 없어요
        torch.onnx.export(m, x, str(out), **kw)
    add_meta(out, {'potato_slot': 'pose', 'names': 'coco-wholebody-133', 'imgsz': '[384, 288]', 'trained_at': time.strftime('%Y-%m-%dT%H:%M:%S'), **(extra or {})})
    return check(out, 'pose')


def main():
    ap = argparse.ArgumentParser(description='포테 스튜디오 리깅 모델 내보내기·검사')
    ap.add_argument('--check', help='검사할 .onnx')
    ap.add_argument('--slot', choices=list(SLOTS), help='모델 자리')
    ap.add_argument('--yolo', help='Ultralytics .pt → .onnx')
    ap.add_argument('--pose', help='관절 점 모델 .pt/.pth → .onnx')
    ap.add_argument('--out', help='내보낼 .onnx')
    a = ap.parse_args()
    try:
        if a.check:
            slot = a.slot or meta_of(a.check)[0].get('potato_slot')
            if not slot:
                print('자리를 알 수 없어요. --slot으로 알려 주세요.')
                return 2
            r = check(a.check, slot)
            print(f"맞아요: {Path(a.check).name} → '{SLOTS[slot]['label']}' 자리 (입력 {', '.join(r['inputs'])}, 출력 {', '.join(r['outputs'])})")
        elif a.yolo:
            r = export_yolo(a.yolo, a.slot, a.out)
            print('내보냈어요:', a.out, r['outputs'])
        elif a.pose:
            r = export_pose(a.pose, a.out)
            print('내보냈어요:', a.out, r['outputs'])
        else:
            ap.print_help()
            return 2
    except Bad as e:
        print('맞지 않아요:', e)
        return 1
    return 0


if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    sys.exit(main())
