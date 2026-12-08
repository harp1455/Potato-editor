# -*- coding: utf-8 -*-
# 포테 스튜디오: 캐릭터 움직이기 AI 직접 가르치기 (리깅 학습 도구)
#
# 포테 스튜디오의 '학습 자료 내보내기'(Training Studio)로 만든 자료(data-로 시작하는 폴더)로
# 캐릭터 움직이기가 쓰는 AI를 내 그림에 맞게 더 가르쳐요.
#   person    사람 찾기 (deepghs anime_person_detection v1.1_n, 캐릭터 움직이기)        → 자리 person
#   eye       눈 찾기 (deepghs anime_eye_detection v1.0_n)                              → 자리 eye
#   head      머리 찾기 (deepghs anime_head_detection v2.0_s, 사람별로 나누기)           → 자리 detH
#   hand      손 찾기 (deepghs anime_hand_detection v1.0_s, 사람별로 나누기)             → 자리 detN
#   person-s  사람 찾기 큰 모델 (deepghs anime_person_detection v1.3_s, 사람별로 나누기) → 자리 detP
#   pose      관절 점 133개 찾기 (DWPose-l 384×288). 그래픽카드 8GB 이상 또는 코랩 권장 → 자리 pose
# 다 가르치면 '결과' 폴더에 포테 스튜디오에 넣을 .onnx와, 한 번에 넣는 모델팩(내-리깅-모델.potatomodel)을 만들어요.
#
# 보통은 '학습하기.bat'을 두 번 눌러 켜요. 직접 켤 때:  python train.py [--task person|eye|head|hand|person-s|pose|rig|...] [--yes]
#   --dry-run : 자료만 합쳐서 학습 폴더를 만들고 끝내요 (가르치지 않아요. 확인·시험용, torch 없이 돼요)
# 처음에는 파이썬 기본 도구만 써요. 필요한 것(torch, ultralytics 등)은 알아서 설치해요.
import argparse
import hashlib
import json
import os
import random
import shutil
import subprocess
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

try:   # 윈도우 창에서도 한글이 깨지지 않게
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
WORK = HERE / '작업'          # 합친 자료와 학습 기록 (지워도 돼요. 다음에 다시 만들어요)
OUT = HERE / '결과'           # 포테 스튜디오에 넣을 모델
ORIG = HERE / '원본모델'      # 처음 받은 원래 모델

# 시험해 본 판으로 맞춰 둬요 (흰칠 학습 도구와 같은 판이라 한 번 받으면 같이 써요)
TORCH = ['torch==2.7.1', 'torchvision==0.22.1']
TORCH_CUDA = 'https://download.pytorch.org/whl/cu126'   # GTX 1650 같은 그래픽카드도 되는 판
TORCH_CPU = 'https://download.pytorch.org/whl/cpu'
ULTRA = '8.4.228'
OTHERS = ['ultralytics==' + ULTRA, 'onnx==1.23.2', 'onnxslim==0.1.99', 'onnxruntime']
FORMAT = 'potato-ts-export/1'
HFR = 'https://huggingface.co/'

# 할 일마다: 앱 자리, 원래 모델, 자료(yolo-det 폴더), 반복 횟수, 결과 이름, 라이선스
TASKS = {
    'person': dict(slot='person', label='사람 찾기', url=HFR + 'deepghs/anime_person_detection/resolve/main/person_detect_v1.1_n/model.pt', pt='person_detect_v1.1_n.pt',
                   data='person', epochs=60, out='내-사람찾기.onnx', license='MIT (deepghs) · 학습 도구 Ultralytics AGPL-3.0'),
    'eye': dict(slot='eye', label='눈 찾기', url=HFR + 'deepghs/anime_eye_detection/resolve/main/eye_detect_v1.0_n/model.pt', pt='eye_detect_v1.0_n.pt',
                data='eye', epochs=60, out='내-눈찾기.onnx', license='OpenRAIL (deepghs, 사용 제한이 따라가요) · 학습 도구 Ultralytics AGPL-3.0'),
    'head': dict(slot='detH', label='머리 찾기', url=HFR + 'deepghs/anime_head_detection/resolve/main/head_detect_v2.0_s/model.pt', pt='head_detect_v2.0_s.pt',
                 data='head', epochs=60, out='내-머리찾기.onnx', license='MIT (deepghs) · 학습 도구 Ultralytics AGPL-3.0'),
    'hand': dict(slot='detN', label='손 찾기', url=HFR + 'deepghs/anime_hand_detection/resolve/main/hand_detect_v1.0_s/model.pt', pt='hand_detect_v1.0_s.pt',
                 data='hand', epochs=60, out='내-손찾기.onnx', license='OpenRAIL (deepghs, 사용 제한이 따라가요) · 학습 도구 Ultralytics AGPL-3.0'),
    'person-s': dict(slot='detP', label='사람 찾기 (큰 모델)', url=HFR + 'deepghs/anime_person_detection/resolve/main/person_detect_v1.3_s/model.pt', pt='person_detect_v1.3_s.pt',
                     data='person', epochs=60, out='내-사람찾기-큰.onnx', license='MIT (deepghs) · 학습 도구 Ultralytics AGPL-3.0'),
    'pose': dict(slot='pose', label='관절 점 찾기 (133점)', url=HFR + 'yzd-v/DWPose/resolve/main/dw-ll_ucoco_384.pth', pt='dw-ll_ucoco_384.pth',
                 data='pose', epochs=30, out='내-관절찾기.onnx', license='Apache-2.0 (DWPose) · 원래 학습 자료 COCO-WholeBody·UBody 약관 확인 전에는 개인용'),
}
GROUPS = {'rig': ['person', 'eye'], 'detect': ['head', 'hand', 'person-s'], 'all-local': ['person', 'eye', 'head', 'hand', 'person-s']}
CLOUD_ONLY = {
    'isnet': '인물 윤곽(isnet)은 1024 크기라 그래픽카드 메모리가 8GB 넘게 들어요. 코랩 노트의 "고급: 인물 윤곽" 칸을 써 주세요.',
    'people': '인물별 나누기(RTMDet-Ins)는 MMDetection과 12GB 넘는 그래픽카드가 필요해요. 읽어보기.txt의 "클라우드에서만" 칸을 봐 주세요.',
    'samdec': '윤곽 따기 디코더(MobileSAM)는 실험이에요. 효과가 확실하지 않아서 아직 학습 도구에 넣지 않았어요 (읽어보기.txt 참고).',
}


def say(*a):
    print(*a, flush=True)


def line():
    say('-' * 60)


def ask(q, default='y', yes=False):
    if yes:
        return default
    try:
        a = input(q).strip().lower()
    except EOFError:
        return default
    return a or default


# ---- 1) 필요한 것 설치 ----
def has_nvidia():
    exe = shutil.which('nvidia-smi')
    if not exe:
        return False
    try:
        return subprocess.run([exe, '-L'], capture_output=True, timeout=20).returncode == 0
    except Exception:
        return False


def pip(args):
    cmd = [sys.executable, '-m', 'pip', 'install', '--disable-pip-version-check'] + args
    say('  > pip install ' + ' '.join(args))
    if subprocess.call(cmd) != 0:
        say('\n설치하다가 멈췄어요. 인터넷 연결을 확인하고 다시 켜 주세요. (같은 것을 다시 받지는 않아요)')
        sys.exit(2)


def missing(mod):
    try:
        __import__(mod)
        return False
    except Exception:
        return True


def setup():
    """처음 한 번: torch(그래픽카드용 또는 CPU용), ultralytics 등을 이 환경에 설치해요. 이미 있으면 건너뛰어요."""
    todo = False
    if missing('torch') or missing('torchvision'):
        gpu = has_nvidia()
        line()
        say('학습 도구(PyTorch)를 설치해요. ' + ('NVIDIA 그래픽카드가 보여서 그래픽카드용(약 2.5GB)으로 받아요.' if gpu else '그래픽카드(NVIDIA)를 찾지 못해서 CPU용으로 받아요. CPU 학습은 아주 느려요.'))
        say('처음 한 번만 받아요. 10~30분쯤 걸릴 수 있어요.')
        pip(TORCH + ['--index-url', TORCH_CUDA if gpu else TORCH_CPU])
        todo = True
    want = []
    try:
        import ultralytics
        if ultralytics.__version__ != ULTRA:
            want.append('ultralytics==' + ULTRA)
    except Exception:
        want.append('ultralytics==' + ULTRA)
    for mod, spec in [('onnx', OTHERS[1]), ('onnxslim', OTHERS[2]), ('onnxruntime', OTHERS[3])]:
        if missing(mod):
            want.append(spec)
    if want:
        line()
        say('YOLO 학습 도구(ultralytics)와 모델 내보내기 도구를 설치해요.')
        pip(want)
        todo = True
    return todo


# ---- 2) 원래 모델 받기 ----
def fetch(url, to):
    to.parent.mkdir(parents=True, exist_ok=True)
    if to.exists() and to.stat().st_size > 0:
        return to
    part = to.with_name(to.name + '.part')
    say(f'원래 모델을 받아요: {to.name}')
    req = urllib.request.Request(url, headers={'User-Agent': 'potato-editor-rigkit'})
    for tries in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r, open(part, 'wb') as f:
                total, got, t0 = int(r.headers.get('Content-Length') or 0), 0, 0
                while True:
                    b = r.read(1 << 20)
                    if not b:
                        break
                    f.write(b)
                    got += len(b)
                    if time.time() - t0 > 0.5:
                        t0 = time.time()
                        print(f'\r  {got / 1e6:.1f}MB' + (f' / {total / 1e6:.1f}MB' if total else ''), end='', flush=True)
            print()
            if total and part.stat().st_size != total:
                raise IOError('덜 받았어요')
            part.replace(to)
            return to
        except Exception as e:
            say(f'  받지 못했어요 ({e}). ' + ('다시 받아요.' if tries < 2 else ''))
            time.sleep(2)
    say('원래 모델을 받지 못했어요. 인터넷 연결을 확인하고 다시 켜 주세요.')
    sys.exit(3)


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()


# ---- 3) 자료 모으기: data-로 시작하는 폴더를 모두 찾아 하나로 합쳐요 ----
SKIP = {'.venv', '작업', '결과', '원본모델', '__pycache__'}


def find_data(root=HERE):
    out = []
    for r, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in SKIP and not d.startswith('.'))
        p = Path(r)
        if p.name.startswith('data') and (p / 'info.json').exists():
            try:
                fmt = json.loads((p / 'info.json').read_text(encoding='utf-8')).get('format')
            except Exception:
                fmt = None
            if fmt == FORMAT:
                out.append(p)
                dirs[:] = []
    return sorted(out, key=lambda p: p.name)   # 이름(만든 때) 차례


def merge(datas):
    """샘플 id마다 하나만: 판(revision)이 높은 것, 같으면 나중에 만든 폴더 것. → {id: {dir, split, file, revision, …}}"""
    got = {}
    for d in datas:
        info = json.loads((d / 'info.json').read_text(encoding='utf-8'))
        for s in info.get('samples', []):
            it = dict(s, dir=d)
            o = got.get(s['id'])
            if o is None or (s.get('revision', 1), d.name) >= (o.get('revision', 1), o['dir'].name):
                got[s['id']] = it
    return got


def put(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists():
        dst.unlink()
    try:
        os.link(src, dst)   # 같은 디스크면 복사하지 않고 이어만 둬요 (자리를 안 차지해요)
    except Exception:
        shutil.copy2(src, dst)


def build_yolo(kind, merged):
    """yolo-det/<kind>의 정답 글 + 자료 폴더의 images/<나누기> 그림 → 작업/자료-<kind> (Ultralytics 모양). 시험용(test)은 넣지 않아요.
    정답 글 파일이 있는 그림만 넣어요 (빈 글 = '여기는 없어요' 그림, 글 파일이 없으면 그 그림은 이 종류의 정답이 없어요: 예) 눈을 '다 봤어요' 안 함)"""
    root = WORK / ('자료-' + kind)
    if root.exists():
        shutil.rmtree(root)
    n = {'train': 0, 'val': 0, 'empty': 0, 'boxes': 0, 'noLabel': 0}
    rows = []
    for sid, it in sorted(merged.items()):
        sp = it['split']
        if sp not in ('train', 'val'):
            continue
        d, fname = it['dir'], Path(it['file']).name
        lab = d / 'yolo-det' / kind / 'labels' / sp / (Path(fname).stem + '.txt')
        if not lab.exists():
            n['noLabel'] += 1
            continue
        img = d / 'yolo-det' / kind / 'images' / sp / fname   # 예전 자료(그림 사본이 있는 것)
        if not img.exists():
            img = d / 'images' / sp / fname
        if not img.exists():
            say(f'  그림이 없어서 뺐어요: {fname}')
            continue
        put(img, root / 'images' / sp / fname)
        t = lab.read_text(encoding='utf-8')
        (root / 'labels' / sp).mkdir(parents=True, exist_ok=True)
        (root / 'labels' / sp / (Path(fname).stem + '.txt')).write_text(t, encoding='utf-8')
        n[sp] += 1
        k = len([x for x in t.split('\n') if x.strip()])
        n['boxes'] += k
        n['empty'] += 0 if k else 1
        rows.append((sid, sp, it.get('revision', 1)))
    if not n['val'] and n['train']:   # 검증용 그림이 하나도 없으면 학습용 하나를 같이 써요
        first = sorted((root / 'images' / 'train').glob('*'))[0]
        put(first, root / 'images' / 'val' / first.name)
        (root / 'labels' / 'val').mkdir(parents=True, exist_ok=True)
        shutil.copy2(root / 'labels' / 'train' / (first.stem + '.txt'), root / 'labels' / 'val' / (first.stem + '.txt'))
        n['valFromTrain'] = 1
    yaml = root / 'data.yaml'
    yaml.parent.mkdir(parents=True, exist_ok=True)
    yaml.write_text('# 포테 스튜디오 리깅 학습 자료 (train.py가 합쳐 만들었어요)\n'
                    f'path: {json.dumps(str(root))}\ntrain: images/train\nval: images/val\nnc: 1\nnames: {json.dumps([kind])}\n', encoding='utf-8')
    sig = hashlib.sha1(json.dumps(rows).encode()).hexdigest()[:12]
    return yaml, n, sig


def build_pose(merged):
    """coco/coco_wholebody_{train,val}.json → [{img, bbox, area, kp(133×3), split}] (정답 점이 하나라도 있는 사람만)"""
    cache, out = {}, {'train': [], 'val': []}
    for sid, it in sorted(merged.items()):
        sp = it['split']
        if sp not in out:
            continue
        key = (it['dir'], sp)
        if key not in cache:
            f = it['dir'] / 'coco' / f'coco_wholebody_{sp}.json'
            j = json.loads(f.read_text(encoding='utf-8')) if f.exists() else {'images': [], 'annotations': []}
            ims = {im['id']: im for im in j['images']}
            by = {}
            for a in j['annotations']:
                by.setdefault(ims[a['image_id']].get('potato_id'), []).append(a)
            cache[key] = by
        for a in cache[key].get(sid, []):
            kp = []
            for k in ('keypoints', 'foot_kpts', 'face_kpts', 'lefthand_kpts', 'righthand_kpts'):
                v = a[k]
                kp += [v[i:i + 3] for i in range(0, len(v), 3)]
            if not any(v > 0 for _, _, v in kp) or a['bbox'][2] < 2 or a['bbox'][3] < 2:
                continue
            out[sp].append(dict(img=str(it['dir'] / it['file']), bbox=a['bbox'], area=a['area'], kp=kp, id=sid))
    rows = sorted((x['id'], x['img'], tuple(x['bbox'])) for sp in out for x in out[sp])
    sig = hashlib.sha1(json.dumps(rows).encode()).hexdigest()[:12]
    return out, sig


# ---- 4) 가르치기 ----
def device_info(force_cpu=False):
    import torch
    if not force_cpu and torch.cuda.is_available():
        name = torch.cuda.get_device_name(0)
        mem = torch.cuda.get_device_properties(0).total_memory / 2**30
        return 0, name, mem
    return 'cpu', 'CPU', 0


def gtx16(name):
    return any(x in name.upper() for x in ('GTX 16', '1650', '1660', '1630'))   # GTX 16 시리즈는 반정밀도(AMP) 학습에서 값이 깨지는 일이 있어요


def is_oom(e):
    return 'out of memory' in str(e).lower() or type(e).__name__ == 'OutOfMemoryError'


def pick_batch(key, mem):
    big = key in ('head', 'hand', 'person-s')
    if not mem:
        return 4
    if key == 'pose':
        return 4 if mem < 6 else 8 if mem < 10 else 16 if mem < 20 else 32
    if big:
        return 4 if mem < 6 else 8 if mem < 10 else 16
    return 8 if mem < 6 else 16 if mem < 12 else 32   # 4GB 그래픽카드는 8장씩 (모자라면 알아서 줄여요)


def train_yolo(key, yaml, n, sig, args, info):
    from ultralytics import YOLO
    import torch
    T = TASKS[key]
    pt = fetch(T['url'], ORIG / T['pt'])
    dev, dname, mem = device_info(args.device == 'cpu')
    line()
    say(f"[{T['label']}] 학습용 그림 {n['train']}장, 검증용 그림 {n['val']}장 (정답 상자 {n['boxes']}개, 상자 없는 그림 {n['empty']}장)")
    if n.get('noLabel'):
        say(f"  정답이 없는 그림 {n['noLabel']}장은 뺐어요 (예: 눈 상자를 '다 봤어요' 안 한 그림).")
    if n.get('valFromTrain'):
        say('  검증용 그림이 없어서 학습용 하나를 검증에도 써요. 점수는 참고만 하세요.')
    if dev == 'cpu':
        say('주의: 그래픽카드(CUDA)를 쓸 수 없어서 CPU로 가르쳐요. 아주 느려요 (몇 시간~하루). 코랩(무료 그래픽카드)도 생각해 보세요.')
    else:
        say(f'그래픽카드: {dname} ({mem:.1f}GB)')
    amp = dev != 'cpu' and not gtx16(dname)
    batch = args.batch or pick_batch(key, mem)
    epochs = args.epochs or T['epochs']
    run = WORK / '기록' / key
    last = run / 'weights' / 'last.pt'
    mark = run / '자료서명.txt'
    resume = False
    if last.exists() and not (run / '끝.txt').exists() and mark.exists() and mark.read_text(encoding='utf-8').strip() == sig and not args.fresh:
        resume = ask('지난번에 가르치다 멈춘 기록이 있어요. 이어서 할까요? [Y/n] ', 'y', args.yes).startswith('y')
    before = score_yolo(pt, yaml, dev) if not resume else None
    while True:
        try:
            if resume:
                say('이어서 가르쳐요.')
                YOLO(str(last)).train(resume=True, workers=args.workers)
            else:
                if run.exists():
                    shutil.rmtree(run, ignore_errors=True)
                run.mkdir(parents=True, exist_ok=True)
                mark.write_text(sig, encoding='utf-8')
                say(f"가르치기 시작: {epochs}번 반복, 한 번에 {batch}장, 그림 크기 640. 화면의 표에서 Epoch이 {epochs}까지 가면 끝나요.")
                say('중간에 창을 닫아도, 다시 켜면 이어서 할 수 있어요.')
                YOLO(str(pt)).train(
                    data=str(yaml), epochs=epochs, imgsz=640, batch=batch, device=dev, workers=args.workers, amp=amp,
                    project=str(run.parent), name=run.name, exist_ok=True,
                    # 원래 모델이 배운 것을 잊지 않게: 앞쪽 10층(그림을 보는 눈)은 그대로 두고, 작은 걸음(lr)으로 조금씩 고쳐요
                    freeze=10, optimizer='AdamW', lr0=0.0005, lrf=0.1, cos_lr=True, warmup_epochs=min(1, epochs),
                    patience=args.patience, close_mosaic=min(10, epochs), plots=False, seed=0, deterministic=False)
            break
        except Exception as e:
            if dev != 'cpu' and is_oom(e) and batch > 1 and not resume:
                batch = max(1, batch // 2)
                torch.cuda.empty_cache()
                say(f'그래픽카드 메모리가 모자라요. 한 번에 {batch}장으로 줄여 다시 해요.')
                continue
            raise
    best = run / 'weights' / 'best.pt'
    if not best.exists():
        best = last
    (run / '끝.txt').write_text(time.strftime('%Y-%m-%d %H:%M'), encoding='utf-8')
    after = score_yolo(best, yaml, dev)
    import export_onnx as EX
    say('포테 스튜디오에 넣을 모델(.onnx)로 내보내요...')
    dst = OUT / T['out']
    EX.export_yolo(best, T['slot'], dst, extra=dict(dataset_hash=info.get('hash'), base_sha256=sha256(pt), base_model=T['pt'], license=T['license']))
    shutil.copy2(best, OUT / (Path(T['out']).stem + '.pt'))   # 나중에 이어서 가르칠 때 쓰는 원본
    say(f'  확인했어요: {dst.name} (포테 스튜디오에서 읽는 모양이 맞아요)')
    return dict(key=key, label=T['label'], slot=T['slot'], before=before, after=after, out=dst, n=n, epochs=epochs, batch=batch, device=dname, metric='상자 mAP50')


def score_yolo(pt, yaml, dev):
    """검증용 그림으로 잰 점수 (mAP50: 0~1, 높을수록 잘 맞혀요)"""
    from ultralytics import YOLO
    try:
        m = YOLO(str(pt)).val(data=str(yaml), split='val', imgsz=640, batch=1, device=dev, plots=False, verbose=False, workers=0)
        return round(float(m.box.map50), 3)
    except Exception as e:
        say(f'  (점수를 재지 못했어요: {e})')
        return None


# ---- 관절 점 모델 (DWPose): MMPose 없이 PyTorch만으로 ----
class PoseSet:
    def __init__(self, rows, train, flip):
        self.rows, self.train, self.flip = rows, train, flip

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, i):
        import numpy as np
        import cv2
        import potato_pose as PP
        from PIL import Image
        r = self.rows[i]
        im = Image.open(r['img']).convert('RGB')
        x, y, w, h = r['bbox']
        cx, cy, bw, bh = x + w / 2, y + h / 2, w * 1.25, h * 1.25
        if bw / bh > PP.IN_W / PP.IN_H:
            bh = bw * PP.IN_H / PP.IN_W
        else:
            bw = bh * PP.IN_W / PP.IN_H
        rot, flip = 0.0, False
        if self.train:   # 조금씩 흔들어 보여요: 크기 0.75~1.25배, 옮기기 ±10%, 돌리기 ±30°(60%만), 좌우 뒤집기(50%)
            s = random.uniform(0.75, 1.25)
            bw, bh = bw * s, bh * s
            cx += random.uniform(-0.1, 0.1) * bw
            cy += random.uniform(-0.1, 0.1) * bh
            rot = random.uniform(-30, 30) if random.random() < 0.6 else 0.0
            flip = random.random() < 0.5
        pre = min(1.0, 1.5 * PP.IN_W / bw)   # 많이 줄일 때는 먼저 그림 전체를 줄여요 (계단 현상 줄이기)
        if pre < 1.0:
            im = im.resize((max(1, round(im.width * pre)), max(1, round(im.height * pre))), Image.LANCZOS)
        a = np.asarray(im)
        k = PP.IN_W / bw
        c, sn = np.cos(np.deg2rad(rot)), np.sin(np.deg2rad(rot))
        fx = -1.0 if flip else 1.0
        # 그림 좌표 → 입력 좌표: (먼저 줄인 배율) → 상자 가운데로 옮기고 → 돌리고 → 키우고(뒤집기) → 입력 가운데로
        M = np.array([[fx * k * c, fx * k * sn, 0], [-k * sn, k * c, 0]], np.float64)
        M[:, 2] = np.array([PP.IN_W / 2, PP.IN_H / 2]) - M[:, :2] @ np.array([cx, cy])
        Mi = M.copy()
        Mi[:, :2] = M[:, :2] / pre
        inp = cv2.warpAffine(a, Mi, (PP.IN_W, PP.IN_H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
        if self.train and random.random() < 0.5:   # 밝기·대비 조금
            inp = np.clip(inp.astype(np.float32) * random.uniform(0.85, 1.15) + random.uniform(-15, 15), 0, 255)
        inp = (inp.astype(np.float32) - np.array(PP.MEAN, np.float32)) / np.array(PP.STD, np.float32)
        kp = np.array(r['kp'], np.float32)
        xy = kp[:, :2] @ M[:, :2].T + M[:, 2]
        vis = (kp[:, 2] > 0).astype(np.float32)
        if flip:
            idx = np.array(self.flip)
            xy, vis = xy[idx], vis[idx]
        return inp.transpose(2, 0, 1).copy(), xy.astype(np.float32), vis


def pose_score(model, rows, dev):
    """검증용으로 잰 점수: 앱과 같은 자르기(bench.py)로 OKS AP와 몸 PCK"""
    import torch
    import numpy as np
    import bench as B
    if not rows:
        return None
    model.eval()
    out = []
    with torch.no_grad():
        for r in rows:
            x, crop = B.pose_input(B.rgb(r['img']), r['bbox'])
            sx, sy = model(torch.from_numpy(x).to(dev))
            out.append((B.pose_decode(sx[0].float().cpu().numpy(), sy[0].float().cpu().numpy(), crop), r['kp'], r['area'], r['bbox']))
    m, _ = B.pose_metrics(out)
    return dict(oks_ap=None if m['oks_ap'] is None else round(m['oks_ap'], 3), pck_body=None if m['pck']['body'] is None else round(m['pck']['body'], 3), lr_swap=m['lr_swap'])


def train_pose(sets, sig, args, info):
    import torch
    import potato_pose as PP
    import bench as B
    T = TASKS['pose']
    base = fetch(T['url'], ORIG / T['pt'])
    dev, dname, mem = device_info(args.device == 'cpu')
    part = args.pose_part
    if part == 'auto':
        part = 'head' if (dev == 'cpu' or mem < 7.5) else 'full'
    line()
    say(f"[{T['label']}] 학습용 {len(sets['train'])}명, 검증용 {len(sets['val'])}명 (사람 수예요)")
    if dev == 'cpu':
        say('주의: 그래픽카드(CUDA)가 없어서 CPU로 가르쳐요. 아주 느려요. 코랩(T4)을 추천해요.')
    else:
        say(f'그래픽카드: {dname} ({mem:.1f}GB)')
    say('가르치는 곳: ' + ('머리 부분만 (그림을 보는 앞부분은 그대로, 메모리가 적게 들어요. 실험)' if part == 'head' else '모델 전체'))
    amp = dev != 'cpu' and not gtx16(dname)
    batch = args.batch or pick_batch('pose', mem)
    epochs = args.epochs or T['epochs']
    run = WORK / '기록' / 'pose'
    run.mkdir(parents=True, exist_ok=True)
    last, best_p, mark = run / 'last.pt', run / 'best.pt', run / '자료서명.txt'
    val = sets['val'] or sets['train'][:1]
    model = PP.load(base).to(dev)
    start, best, hist = 0, -1.0, []
    resume = last.exists() and mark.exists() and mark.read_text(encoding='utf-8').strip() == f'{sig}:{part}' and not args.fresh and not (run / '끝.txt').exists()
    if resume:
        resume = ask('지난번에 가르치다 멈춘 기록이 있어요. 이어서 할까요? [Y/n] ', 'y', args.yes).startswith('y')
    before = pose_score(model, val, dev) if not resume else None
    flip = B.FLIP
    head_only = part == 'head'
    for p in model.backbone.parameters():
        p.requires_grad = not head_only
    params = [p for p in model.parameters() if p.requires_grad]
    lr = args.lr or (1e-3 if head_only else 4e-4)   # 원래 설정(4e-3)의 1/10 (모델 전체)
    opt = torch.optim.AdamW(params, lr=lr, weight_decay=0.05)
    scaler = torch.amp.GradScaler('cuda', enabled=amp) if hasattr(torch, 'amp') else None
    if resume:
        ck = torch.load(str(last), map_location='cpu', weights_only=False)
        model.load_state_dict(ck['model'])
        opt.load_state_dict(ck['opt'])
        start, best, hist = ck['epoch'] + 1, ck.get('best', -1.0), ck.get('hist', [])
        say(f'이어서 가르쳐요 ({start + 1}번째 반복부터).')
    else:
        for f in (last, best_p, run / '끝.txt'):
            if f.exists():
                f.unlink()
        mark.write_text(f'{sig}:{part}', encoding='utf-8')
    say(f'가르치기 시작: {epochs}번 반복, 한 번에 {batch}명. 중간에 창을 닫아도 다시 켜면 이어서 해요.')
    bad = 0
    ep = start
    while ep < epochs:
        dl = torch.utils.data.DataLoader(PoseSet(sets['train'], True, flip), batch_size=min(batch, max(1, len(sets['train']))), shuffle=True,
                                         num_workers=args.workers, drop_last=len(sets['train']) > batch, persistent_workers=False)
        model.train()
        model.backbone.eval() if head_only else None
        for m in model.modules():   # 그림이 적어서 BN 통계는 원래 것을 그대로 써요
            if isinstance(m, torch.nn.BatchNorm2d):
                m.eval()
        steps = max(1, len(dl)) * epochs
        t0, tot, cnt = time.time(), 0.0, 0
        try:
            for it, (x, xy, vis) in enumerate(dl):
                g = ep * max(1, len(dl)) + it
                for q in opt.param_groups:   # 처음 조금은 천천히, 그다음 코사인으로 줄여요
                    q['lr'] = lr * min(1.0, (g + 1) / 50) * (0.05 + 0.95 * 0.5 * (1 + __import__('math').cos(__import__('math').pi * g / steps)))
                x, xy, vis = x.to(dev), xy.to(dev), vis.to(dev)
                tx, ty, w = PP.simcc_targets(xy, vis)
                with torch.autocast('cuda', enabled=amp) if dev != 'cpu' else torch.autocast('cpu', enabled=False):
                    if head_only:
                        with torch.no_grad():
                            f = model.backbone(x)
                        px, py = model.head(f)
                    else:
                        px, py = model(x)
                loss = PP.kl_loss(px.float(), py.float(), tx, ty, w) / x.shape[0]
                opt.zero_grad(set_to_none=True)
                if scaler and amp:
                    scaler.scale(loss).backward()
                    scaler.step(opt)
                    scaler.update()
                else:
                    loss.backward()
                    opt.step()
                tot += float(loss.detach())
                cnt += 1
                if time.time() - t0 > 5 or it == len(dl) - 1:
                    print(f'\r  {ep + 1}/{epochs}번째 반복: {it + 1}/{len(dl)} 묶음, 손실 {tot / cnt:.4f}', end='', flush=True)
                    t0 = time.time()
        except Exception as e:
            if dev != 'cpu' and is_oom(e) and batch > 1:
                batch = max(1, batch // 2)
                opt.zero_grad(set_to_none=True)
                torch.cuda.empty_cache()
                say(f'\n그래픽카드 메모리가 모자라요. 한 번에 {batch}명으로 줄여 이 반복을 다시 해요.')
                continue
            raise
        print()
        sc = pose_score(model, val, dev)
        val_v = (sc or {}).get('oks_ap') or 0.0
        hist.append(dict(epoch=ep + 1, loss=round(tot / max(1, cnt), 5), **(sc or {})))
        say(f'  검증용 점수: OKS AP {val_v * 100:.1f}점, 몸 PCK {((sc or {}).get("pck_body") or 0) * 100:.1f}점')
        if val_v > best:
            best, bad = val_v, 0
            torch.save({'state_dict': model.state_dict()}, str(best_p))
        else:
            bad += 1
        torch.save({'model': model.state_dict(), 'opt': opt.state_dict(), 'epoch': ep, 'best': best, 'hist': hist}, str(last))
        if bad >= args.patience:
            say(f'{args.patience}번 동안 나아지지 않아서 일찍 끝내요.')
            break
        ep += 1
    if not best_p.exists():
        torch.save({'state_dict': model.state_dict()}, str(best_p))
    (run / '끝.txt').write_text(time.strftime('%Y-%m-%d %H:%M'), encoding='utf-8')
    model = PP.load(best_p).to(dev)
    after = pose_score(model, val, dev)
    import export_onnx as EX
    say('포테 스튜디오에 넣을 모델(.onnx)로 내보내요...')
    dst = OUT / T['out']
    EX.export_pose(best_p, dst, extra=dict(dataset_hash=info.get('hash'), base_sha256=sha256(base), base_model=T['pt'], license=T['license'], trained_part=part))
    shutil.copy2(best_p, OUT / (Path(T['out']).stem + '.pt'))
    say(f'  확인했어요: {dst.name} (포테 스튜디오에서 읽는 모양이 맞아요)')
    pct = lambda r: None if not r else r.get('oks_ap')
    return dict(key='pose', label=T['label'], slot='pose', before=pct(before), after=pct(after), out=dst, n={'train': len(sets['train']), 'val': len(sets['val'])},
                epochs=epochs, batch=batch, device=dname, metric='OKS AP', part=part)


# ---- 5) 모델팩: 결과 폴더의 .onnx를 한 파일로 (포테 스튜디오 설정 > AI 팩 > 내 리깅 모델 > 모델팩 넣기) ----
def make_pack(info):
    import export_onnx as EX
    slots, base, lic = {}, {}, {}
    for f in sorted(OUT.glob('*.onnx')):
        meta, _ = EX.meta_of(f)
        slot = meta.get('potato_slot')
        if not slot or slot in slots:
            continue
        try:
            EX.check(f, slot)
        except EX.Bad as e:
            say(f'  모델팩에서 뺐어요: {f.name} ({e})')
            continue
        slots[slot] = f
        base[slot] = meta.get('base_sha256')
        lic[slot] = meta.get('license')
    if not slots:
        return None
    dst = OUT / '내-리깅-모델.potatomodel'
    man = dict(format='potato-modelpack/1', made=time.strftime('%Y-%m-%dT%H:%M:%S'), slots={s: f.name for s, f in slots.items()}, dataset_hash=info.get('hash'), base=base,
               license='혼자 쓰는 모델이에요. 남에게 나눠 주지 마세요. ' + ' / '.join(f'{s}: {v}' for s, v in lic.items() if v),
               note='포테 스튜디오 설정 > AI 팩 > 내 리깅 모델 > 모델팩 넣기로 한 번에 넣어요.')
    with zipfile.ZipFile(dst, 'w', zipfile.ZIP_STORED) as z:
        z.writestr('manifest.json', json.dumps(man, ensure_ascii=False, indent=1))
        for s, f in slots.items():
            z.write(f, f.name)
    return dst, list(slots)


def pct(v):
    return '-' if v is None else f'{v * 100:.1f}점'


def summary(done, pack):
    OUT.mkdir(parents=True, exist_ok=True)
    rows = ['포테 스튜디오 캐릭터 움직이기 AI 가르치기 결과', time.strftime('만든 때: %Y-%m-%d %H:%M'), '']
    for d in done:
        rows += [f"[{d['label']}] → {d['out'].name} (포테 스튜디오 자리: {d['slot']})",
                 f"  학습용 {d['n']['train']}, 검증용 {d['n']['val']}, {d['epochs']}번 반복, 한 번에 {d['batch']}, {d['device']}" + (f", 가르친 곳: {'머리 부분만' if d.get('part') == 'head' else '모델 전체'}" if d['key'] == 'pose' else ''),
                 f"  검증용 점수({d['metric']}, 100점 만점): 가르치기 전 {pct(d['before'])} → 가르친 뒤 {pct(d['after'])}", '']
    if pack:
        rows += [f'모델팩: {pack[0].name} (자리 {", ".join(pack[1])}) — 한 번에 넣기', '']
    rows += ['점수는 검증용 그림(전체의 15%쯤)에서 잰 거라 그림이 적으면 들쭉날쭉해요.',
             '시험용(test) 그림은 학습에 쓰지 않았어요. 포테 스튜디오의 "내 리깅 모델 견주기"로 기본 모델과 같은 시험용 그림으로 견줘 보세요.',
             '포테 스튜디오에 넣기: 설정 > AI 팩 > 내 리깅 모델 > "모델팩 넣기…"에서 내-리깅-모델.potatomodel을 고르거나, 자리마다 "넣기…"로 .onnx를 골라요.',
             '마음에 안 들면 같은 곳에서 "이전 판으로" 또는 "기본 모델로"를 눌러요.',
             '라이선스: 이 모델은 혼자 쓰는 용도예요 (Ultralytics AGPL-3.0, deepghs OpenRAIL 사용 제한, DWPose 학습 자료 약관). 남에게 나눠 주지 마세요.']
    text = '\n'.join(rows)
    (OUT / '결과-요약.txt').write_text('﻿' + text.replace('\n', '\r\n'), encoding='utf-8')
    line()
    say(text)


def main():
    ap = argparse.ArgumentParser(description='포테 스튜디오 캐릭터 움직이기 AI 가르치기')
    ap.add_argument('--task', default='ask', choices=['ask'] + list(TASKS) + list(GROUPS) + list(CLOUD_ONLY),
                    help='person, eye, head, hand, person-s, pose, rig(=person+eye), detect(=head+hand+person-s), all-local')
    ap.add_argument('--epochs', type=int, default=0, help='반복 횟수 (0이면 알아서)')
    ap.add_argument('--batch', type=int, default=0, help='한 번에 볼 그림 수 (0이면 그래픽카드에 맞춰)')
    ap.add_argument('--patience', type=int, default=20, help='이만큼 반복해도 나아지지 않으면 일찍 끝내요')
    ap.add_argument('--workers', type=int, default=2)
    ap.add_argument('--device', choices=['auto', 'cpu'], default='auto')
    ap.add_argument('--pose-part', choices=['auto', 'head', 'full'], default='auto', help='관절 점 모델: head = 머리 부분만(4GB용, 실험), full = 전체')
    ap.add_argument('--lr', type=float, default=0, help='관절 점 모델 학습 걸음 (0이면 알아서)')
    ap.add_argument('--yes', action='store_true', help='묻지 않고 기본으로')
    ap.add_argument('--fresh', action='store_true', help='멈춘 기록이 있어도 처음부터')
    ap.add_argument('--no-setup', action='store_true', help='설치 확인을 건너뛰어요 (코랩 등)')
    ap.add_argument('--dry-run', action='store_true', help='자료만 합쳐서 학습 폴더를 만들고 끝내요 (가르치지 않아요)')
    ap.add_argument('--data-root', default=str(HERE), help='data- 폴더를 찾을 곳 (기본: 이 폴더)')
    args = ap.parse_args()

    say('포테 스튜디오: 캐릭터 움직이기 AI 가르치기')
    if not ((3, 10) <= sys.version_info[:2] <= (3, 12)) and not args.dry_run:
        say(f'주의: 파이썬 {sys.version_info[0]}.{sys.version_info[1]}이에요. 3.10~3.12에서 시험했어요. 안 되면 3.12를 설치해 주세요.')
    if args.task in CLOUD_ONLY:
        say(CLOUD_ONLY[args.task])
        return
    if not args.no_setup and not args.dry_run and setup():
        say('설치를 마쳤어요. 이어서 시작해요.')
        sys.exit(subprocess.call([sys.executable, str(Path(__file__).resolve())] + sys.argv[1:] + ['--no-setup']))

    datas = find_data(Path(args.data_root))
    if not datas:
        say('\n학습 자료가 없어요. 포테 스튜디오의 "학습 자료 내보내기"로 만든 data-로 시작하는 폴더를 이 폴더 안에 넣어 주세요.')
        sys.exit(1)
    merged = merge(datas)
    hashes = sorted(f"{k}:{v.get('revision', 1)}" for k, v in merged.items() if v['split'] in ('train', 'val'))
    info = dict(hash=hashlib.sha256('\n'.join(hashes).encode()).hexdigest())   # 학습에 쓴 자료의 지문 (모델에 적어 둬요)
    cnt = {s: sum(1 for v in merged.values() if v['split'] == s) for s in ('train', 'val', 'test')}
    line()
    say(f'학습 자료 폴더 {len(datas)}개를 합쳐요: ' + ', '.join(d.name for d in datas))
    say(f"샘플 {len(merged)}장 (학습용 {cnt['train']}, 검증용 {cnt['val']}, 시험용 {cnt['test']} — 시험용은 가르치는 데 쓰지 않아요)")

    task = args.task
    if task == 'ask':
        say('\n무엇을 가르칠까요?')
        say('  1) 사람 찾기 (캐릭터가 몇 명인지·어디 있는지)')
        say('  2) 눈 찾기 (눈 깜빡임 자리)')
        say('  3) 사람 찾기 + 눈 찾기 (1 → 2 차례로, 추천)')
        say('  4) 머리·손 찾기, 큰 사람 찾기 (사람별로 나누기. 4GB 그래픽카드면 빠듯해요)')
        say('  5) 관절 점 찾기 (DWPose, 그래픽카드 8GB 이상 또는 코랩 추천. 4GB면 머리 부분만 가르쳐요, 실험)')
        say('  q) 그만')
        a = ask('번호를 누르고 Enter [3]: ', '3')
        task = {'1': 'person', '2': 'eye', '3': 'rig', '4': 'detect', '5': 'pose'}.get(a[:1])
        if not task:
            say('그만할게요.')
            return
    keys = GROUPS.get(task, [task])

    built, done = {}, []
    for key in keys:
        T = TASKS[key]
        if key == 'pose':
            if 'pose' not in built:
                built['pose'] = build_pose(merged)
            sets, sig = built['pose']
            say(f"[관절 점] 학습용 {len(sets['train'])}명, 검증용 {len(sets['val'])}명 (정답 점이 있는 사람)")
            if args.dry_run:
                continue
            if not sets['train']:
                say("관절 점 정답이 있는 사람이 없어요. 정답 고치기 창의 관절 탭에서 묶음마다 '다 봤어요'를 눌러 주세요.")
                continue
            import torch   # noqa: F401
            done.append(train_pose(sets, sig, args, info))
            continue
        if T['data'] not in built:
            built[T['data']] = build_yolo(T['data'], merged)
        yaml, n, sig = built[T['data']]
        say(f"[{T['label']}] 자료: {yaml.parent} (학습용 {n['train']}, 검증용 {n['val']}, 상자 {n['boxes']}개)")
        if args.dry_run:
            continue
        if n['train'] < 1:
            say(f"[{T['label']}] 학습용 그림이 없어서 건너뛰어요.")
            continue
        import torch   # noqa: F401  (설치를 마친 뒤에 불러요)
        done.append(train_yolo(key, yaml, n, sig, args, info))
    if args.dry_run:
        (WORK / '자료-요약.json').parent.mkdir(parents=True, exist_ok=True)
        rep = dict(datas=[d.name for d in datas], samples=len(merged), split=cnt, hash=info['hash'],
                   yolo={k: dict(yaml=str(v[0]), **v[1]) for k, v in built.items() if k != 'pose'},
                   pose={sp: len(v) for sp, v in built['pose'][0].items()} if 'pose' in built else None)
        (WORK / '자료-요약.json').write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding='utf-8')
        say('자료만 만들었어요 (--dry-run): ' + str(WORK / '자료-요약.json'))
        return
    if not done:
        sys.exit(1)
    pack = make_pack(info)
    summary(done, pack)
    say(f'\n다 했어요! 결과 폴더: {OUT}')
    if os.name == 'nt' and not args.yes:
        try:
            os.startfile(str(OUT))
        except Exception:
            pass


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        say('\n멈췄어요. 다시 켜면 이어서 할 수 있어요.')
        sys.exit(130)
