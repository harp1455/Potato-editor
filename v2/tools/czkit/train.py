# -*- coding: utf-8 -*-
# 포테 스튜디오: 흰칠 모델 직접 가르치기 (학습 도구)
#
# 포테 스튜디오의 '흰칠 모델 가르칠 자료 내보내기'로 만든 자료(data-로 시작하는 폴더)로
# 자동 흰칠이 쓰는 두 모델을 내 그림에 맞게 더 가르쳐요.
#   1) 찾기 모델  (deepghs/anime_censor_detection의 censor_detect_v1.0_s, 640)
#   2) 모양 모델 빠르게  (01miku/anime-nsfw-segm-yolo26의 nano, 640)
#   3) 모양 모델 정밀하게 (같은 곳의 medium, 1280. 그래픽카드 메모리가 넉넉할 때나 코랩에서)
# 다 가르치면 '결과' 폴더에 포테 스튜디오에 바로 넣을 수 있는 .onnx 파일을 만들어요.
#
# 보통은 '학습하기.bat'을 두 번 눌러 켜요. 직접 켤 때:  python train.py [--task detect|segment|segment-m|all] [--yes]
# 이 파일은 처음에 파이썬 기본 도구만 써요. 필요한 것(torch, ultralytics 등)은 알아서 설치해요.
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

try:   # 윈도우 창에서도 한글이 깨지지 않게
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

HERE = Path(__file__).resolve().parent
WORK = HERE / '작업'          # 합친 자료와 학습 기록 (지워도 돼요. 다음에 다시 만들어요)
OUT = HERE / '결과'           # 포테 스튜디오에 넣을 모델
ORIG = HERE / '원본모델'      # 처음 받은 원래 모델

# 시험해 본 판으로 맞춰 둬요 (다른 판은 결과 모양이 달라질 수 있어요)
TORCH = ['torch==2.7.1', 'torchvision==0.22.1']
TORCH_CUDA = 'https://download.pytorch.org/whl/cu126'   # GTX 1650 같은 그래픽카드도 되는 판
TORCH_CPU = 'https://download.pytorch.org/whl/cpu'
ULTRA = '8.4.228'
OTHERS = ['ultralytics==' + ULTRA, 'onnx==1.23.2', 'onnxslim==0.1.99', 'onnxruntime']

DET_NAMES = ['nipple_f', 'penis', 'pussy']
SEG_NAMES = ['anus', 'nipple', 'penis', 'vagina', 'female face', 'male face', 'pubic hair']
# 할 일마다: 원래 모델, 자료 종류, 그림 크기, 내보낼 때 opset(원래 파일과 같게), 결과 이름
TASKS = {
    'detect': dict(label='찾기 모델', url='https://huggingface.co/deepghs/anime_censor_detection/resolve/main/censor_detect_v1.0_s/model.pt',
                   pt='censor_detect_v1.0_s.pt', kind='detect', imgsz=640, opset=14, epochs=60, out='내-찾기-모델.onnx', names=DET_NAMES),
    'segment': dict(label='모양 모델 (빠르게)', url='https://huggingface.co/01miku/anime-nsfw-segm-yolo26/resolve/main/nsfw-anime-nano-x640.pt',
                    pt='nsfw-anime-nano-x640.pt', kind='segment', imgsz=640, opset=20, epochs=80, out='내-모양-모델-빠르게.onnx', names=SEG_NAMES),
    'segment-m': dict(label='모양 모델 (정밀하게)', url='https://huggingface.co/01miku/anime-nsfw-segm-yolo26/resolve/main/nsfw-anime-medium-x1280.pt',
                      pt='nsfw-anime-medium-x1280.pt', kind='segment', imgsz=1280, opset=20, epochs=60, out='내-모양-모델-정밀하게.onnx', names=SEG_NAMES),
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
    req = urllib.request.Request(url, headers={'User-Agent': 'potato-editor-czkit'})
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


# ---- 3) 자료 모으기: data-로 시작하는 폴더를 모두 찾아 하나로 합쳐요 ----
SKIP = {'.venv', '작업', '결과', '원본모델', '__pycache__'}


def find_data():
    out = []
    for root, dirs, files in os.walk(HERE):
        dirs[:] = sorted(d for d in dirs if d not in SKIP and not d.startswith('.'))
        p = Path(root)
        if p.name.startswith('data') and (p / 'detect' / 'data.yaml').exists() and (p / 'segment' / 'data.yaml').exists():
            out.append(p)
            dirs[:] = []
    return sorted(out, key=lambda p: p.name)   # 이름(만든 때) 차례: 같은 그림이 여러 번 나오면 나중에 만든 자료가 이겨요


IMG = {'.png', '.jpg', '.jpeg', '.webp', '.bmp'}


def gather(datas, kind):
    """그림 이름(확장자 뺀 것)마다 {split, img, label} — 나중 폴더가 앞 폴더를 덮어써요"""
    got = {}
    for d in datas:
        for split in ('train', 'val'):
            for img in sorted((d / kind / 'images' / split).glob('*')):
                if img.suffix.lower() not in IMG:
                    continue
                lab = d / kind / 'labels' / split / (img.stem + '.txt')
                got[img.stem] = dict(split=split, img=img, label=lab if lab.exists() else None, src=d.name)
    return got


def put(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.link(src, dst)   # 같은 디스크면 복사하지 않고 이어만 둬요 (자리를 안 차지해요)
    except Exception:
        shutil.copy2(src, dst)


def build(kind, names, datas):
    got = gather(datas, kind)
    root = WORK / ('자료-' + kind)
    if root.exists():
        shutil.rmtree(root)
    n = {'train': 0, 'val': 0, 'empty': 0}
    for stem, it in got.items():
        put(it['img'], root / 'images' / it['split'] / it['img'].name)
        t = it['label'].read_text(encoding='utf-8') if it['label'] else ''
        (root / 'labels' / it['split']).mkdir(parents=True, exist_ok=True)
        (root / 'labels' / it['split'] / (stem + '.txt')).write_text(t, encoding='utf-8')
        n[it['split']] += 1
        n['empty'] += 0 if t.strip() else 1
    if not n['val'] and n['train']:   # 확인용 그림이 하나도 없으면 학습용 하나를 같이 써요
        first = sorted((root / 'images' / 'train').glob('*'))[0]
        put(first, root / 'images' / 'val' / first.name)
        (root / 'labels' / 'val').mkdir(parents=True, exist_ok=True)
        shutil.copy2(root / 'labels' / 'train' / (first.stem + '.txt'), root / 'labels' / 'val' / (first.stem + '.txt'))
        n['val'] = 1
    yaml = root / 'data.yaml'
    yaml.write_text('# 포테 스튜디오 흰칠 학습 자료 (train.py가 합쳐 만들었어요)\n'
                    f'path: {json.dumps(str(root))}\ntrain: images/train\nval: images/val\n'
                    f'nc: {len(names)}\nnames: {json.dumps(names, ensure_ascii=False)}\n', encoding='utf-8')
    sig = hashlib.sha1(json.dumps(sorted((k, v['split'], str(v['img']), v['img'].stat().st_size) for k, v in got.items())).encode()).hexdigest()[:12]
    return yaml, n, sig


# ---- 4) 가르치기 ----
def device_info(force_cpu=False):
    import torch
    if not force_cpu and torch.cuda.is_available():
        name = torch.cuda.get_device_name(0)
        mem = torch.cuda.get_device_properties(0).total_memory / 2**30
        return 0, name, mem
    return 'cpu', 'CPU', 0


def pick_batch(task, mem):
    if not mem:
        return 4 if task != 'segment-m' else 1
    if task == 'segment-m':
        return 1 if mem < 6 else 2 if mem < 10 else 6 if mem < 20 else 12
    return 8 if mem < 6 else 16 if mem < 12 else 32   # 4GB 그래픽카드는 8장씩 (모자라면 알아서 줄여요)


def is_oom(e):
    return 'out of memory' in str(e).lower() or type(e).__name__ == 'OutOfMemoryError'


def train_one(key, yaml, n, sig, args):
    from ultralytics import YOLO
    import torch
    T = TASKS[key]
    pt = fetch(T['url'], ORIG / T['pt'])
    dev, dname, mem = device_info(args.device == 'cpu')
    line()
    say(f"[{T['label']}] 학습용 그림 {n['train']}장, 확인용 그림 {n['val']}장 (흰칠 없는 그림 {n['empty']}장)")
    if dev == 'cpu':
        say('주의: 그래픽카드(CUDA)를 쓸 수 없어서 CPU로 가르쳐요. 아주 느려요 (몇 시간~하루). 코랩(무료 그래픽카드)도 생각해 보세요.')
    else:
        say(f'그래픽카드: {dname} ({mem:.1f}GB)')
    amp = dev != 'cpu' and not any(x in dname.upper() for x in ('GTX 16', '1650', '1660', '1630'))   # GTX 16 시리즈는 반정밀도(AMP) 학습에서 값이 깨지는 일이 있어요
    batch = args.batch or pick_batch(key, mem)
    epochs = args.epochs or T['epochs']
    run = WORK / '기록' / key
    last = run / 'weights' / 'last.pt'
    mark = run / '자료서명.txt'
    resume = False
    if last.exists() and not (run / '끝.txt').exists() and mark.exists() and mark.read_text(encoding='utf-8').strip() == sig and not args.fresh:
        resume = ask('지난번에 가르치다 멈춘 기록이 있어요. 이어서 할까요? [Y/n] ', 'y', args.yes).startswith('y')
    # 가르치기 전 점수 (원래 모델로 확인용 그림을 얼마나 맞히는지)
    before = score(pt, yaml, T, dev) if not resume else None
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
                say(f"가르치기 시작: {epochs}번 반복, 한 번에 {batch}장, 그림 크기 {T['imgsz']}. 화면의 표에서 Epoch이 {epochs}까지 가면 끝나요.")
                say('중간에 창을 닫아도, 다시 켜면 이어서 할 수 있어요.')
                YOLO(str(pt)).train(
                    data=str(yaml), epochs=epochs, imgsz=T['imgsz'], batch=batch, device=dev, workers=args.workers, amp=amp,
                    project=str(run.parent), name=run.name, exist_ok=True,
                    # 원래 모델이 배운 것을 잊지 않게: 앞쪽 10층(그림을 보는 눈)은 그대로 두고, 작은 걸음(lr)으로 조금씩 고쳐요
                    freeze=10, optimizer='AdamW', lr0=0.0005, lrf=0.1, cos_lr=True, warmup_epochs=1,
                    patience=args.patience, close_mosaic=10, plots=False, seed=0, deterministic=False)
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
    after = score(best, yaml, T, dev)
    out = export(best, T)
    return dict(key=key, label=T['label'], before=before, after=after, out=out, n=n, epochs=epochs, batch=batch, device=dname)


def score(pt, yaml, T, dev):
    """확인용 그림으로 잰 점수 (mAP50: 0~1, 높을수록 잘 맞혀요)"""
    from ultralytics import YOLO
    try:
        m = YOLO(str(pt)).val(data=str(yaml), split='val', imgsz=T['imgsz'], batch=1, device=dev, plots=False, verbose=False, workers=0)
        r = {'box': round(float(m.box.map50), 3)}
        if T['kind'] == 'segment':
            r['mask'] = round(float(m.seg.map50), 3)
        return r
    except Exception as e:
        say(f'  (점수를 재지 못했어요: {e})')
        return None


def export(best, T):
    """포테 스튜디오가 원래 모델과 똑같이 읽도록 내보내요: 입력 'images' [1,3,높이,너비](크기 자유), NMS 없이 날것 그대로, 원래와 같은 opset"""
    from ultralytics import YOLO
    say('포테 스튜디오에 넣을 모델(.onnx)로 내보내요...')
    f = YOLO(str(best)).export(format='onnx', imgsz=T['imgsz'], dynamic=True, simplify=True, opset=T['opset'], batch=1, device='cpu')
    OUT.mkdir(parents=True, exist_ok=True)
    dst = OUT / T['out']
    shutil.copy2(f, dst)
    shutil.copy2(best, OUT / (Path(T['out']).stem + '.pt'))   # 나중에 이어서 가르칠 때 쓰는 원본
    check_onnx(dst, T)
    return dst


def check_onnx(path, T):
    """내보낸 모델을 한 번 돌려서 포테 스튜디오가 읽는 모양인지 봐요"""
    import numpy as np
    import onnxruntime as ort
    s = ort.InferenceSession(str(path), providers=['CPUExecutionProvider'])
    assert s.get_inputs()[0].name == 'images', '입력 이름이 images가 아니에요'
    outs = s.run(None, {'images': np.full((1, 3, 320, 416), 0.45, np.float32)})
    anchors = (320 // 8) * (416 // 8) + (320 // 16) * (416 // 16) + (320 // 32) * (416 // 32)
    nc = len(T['names'])
    if T['kind'] == 'detect':
        assert len(outs) == 1 and list(outs[0].shape) == [1, 4 + nc, anchors], f'모양이 달라요: {[o.shape for o in outs]}'
    else:
        assert len(outs) == 2 and list(outs[0].shape) == [1, 4 + nc + 32, anchors] and list(outs[1].shape) == [1, 32, 80, 104], f'모양이 달라요: {[o.shape for o in outs]}'
    say(f'  확인했어요: {path.name} (포테 스튜디오에서 읽는 모양이 맞아요)')


def pct(r, k):
    return '-' if not r or k not in r else f'{r[k] * 100:.1f}점'


def summary(done):
    OUT.mkdir(parents=True, exist_ok=True)
    rows = ['포테 스튜디오 흰칠 모델 가르치기 결과', time.strftime('만든 때: %Y-%m-%d %H:%M'), '']
    for d in done:
        rows += [f"[{d['label']}] → {d['out'].name}",
                 f"  학습용 그림 {d['n']['train']}장, 확인용 그림 {d['n']['val']}장, {d['epochs']}번 반복, 한 번에 {d['batch']}장, {d['device']}",
                 f"  확인용 그림 점수(상자, 100점 만점): 가르치기 전 {pct(d['before'], 'box')} → 가르친 뒤 {pct(d['after'], 'box')}"]
        if d['key'] != 'detect':
            rows.append(f"  확인용 그림 점수(모양): 가르치기 전 {pct(d['before'], 'mask')} → 가르친 뒤 {pct(d['after'], 'mask')}")
        rows.append('')
    rows += ['점수는 확인용 그림(전체의 15%쯤)에서 잰 거라 그림이 적으면 들쭉날쭉해요. 실제 그림 몇 장에 써 보고 고르는 게 가장 정확해요.',
             '포테 스튜디오에 넣기: 설정 > AI 팩 > 내 검열 모델 > 내 모델 넣기에서 위 .onnx 파일을 고르세요.',
             'AI 메뉴 > 자동 흰칠 더 > "기본 모델과 비교하기"로 원래 모델과 견줘 볼 수 있어요.']
    text = '\n'.join(rows)
    (OUT / '결과-요약.txt').write_text('﻿' + text.replace('\n', '\r\n'), encoding='utf-8')
    line()
    say(text)


def main():
    ap = argparse.ArgumentParser(description='포테 스튜디오 흰칠 모델 가르치기')
    ap.add_argument('--task', choices=['ask', 'detect', 'segment', 'segment-m', 'all', 'both'], default='ask', help='detect=찾기 모델, segment=모양 모델(빠르게), segment-m=모양 모델(정밀하게), both=찾기+빠르게, all=셋 다')
    ap.add_argument('--epochs', type=int, default=0, help='반복 횟수 (0이면 알아서)')
    ap.add_argument('--batch', type=int, default=0, help='한 번에 볼 그림 수 (0이면 그래픽카드에 맞춰)')
    ap.add_argument('--patience', type=int, default=20, help='이만큼 반복해도 나아지지 않으면 일찍 끝내요')
    ap.add_argument('--workers', type=int, default=2)
    ap.add_argument('--device', choices=['auto', 'cpu'], default='auto')
    ap.add_argument('--yes', action='store_true', help='묻지 않고 기본으로')
    ap.add_argument('--fresh', action='store_true', help='멈춘 기록이 있어도 처음부터')
    ap.add_argument('--no-setup', action='store_true', help='설치 확인을 건너뛰어요 (코랩 등)')
    args = ap.parse_args()

    say('포테 스튜디오: 흰칠 모델 가르치기')
    if not ((3, 10) <= sys.version_info[:2] <= (3, 12)):
        say(f'주의: 파이썬 {sys.version_info[0]}.{sys.version_info[1]}이에요. 3.10~3.12에서 시험했어요. 안 되면 3.12를 설치해 주세요.')
    if not args.no_setup and setup():
        say('설치를 마쳤어요. 이어서 시작해요.')
        sys.exit(subprocess.call([sys.executable, str(Path(__file__).resolve())] + sys.argv[1:] + ['--no-setup']))

    datas = find_data()
    if not datas:
        say('\n학습 자료가 없어요. 포테 스튜디오에서 "흰칠 모델 가르칠 자료 내보내기"로 만든 data-로 시작하는 폴더를 이 폴더 안에 넣어 주세요.')
        sys.exit(1)
    line()
    say(f'학습 자료 폴더 {len(datas)}개를 합쳐요: ' + ', '.join(d.name for d in datas))

    task = args.task
    if task == 'ask':
        say('\n무엇을 가르칠까요?')
        say('  1) 찾기 모델 (놓치는 곳을 줄여요)')
        say('  2) 모양 모델 빠르게 (흰칠 모양을 반듯하게)')
        say('  3) 둘 다 (1 → 2 차례로, 추천)')
        say('  4) 모양 모델 정밀하게 (1280 크기. 4GB 그래픽카드에는 버거워요. 코랩 추천)')
        say('  q) 그만')
        a = ask('번호를 누르고 Enter [3]: ', '3')
        task = {'1': 'detect', '2': 'segment', '3': 'both', '4': 'segment-m'}.get(a[:1])
        if not task:
            say('그만할게요.')
            return
    keys = {'both': ['detect', 'segment'], 'all': ['detect', 'segment', 'segment-m']}.get(task, [task])

    import torch   # noqa: F401  (설치를 마친 뒤에 불러요)
    built, done = {}, []
    for key in keys:
        T = TASKS[key]
        if T['kind'] not in built:
            built[T['kind']] = build(T['kind'], T['names'], datas)
        yaml, n, sig = built[T['kind']]
        if n['train'] < 1:
            say('학습용 그림이 없어요.')
            sys.exit(1)
        done.append(train_one(key, yaml, n, sig, args))
    summary(done)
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
