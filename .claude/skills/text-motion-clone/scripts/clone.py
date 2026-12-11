"""자막 움직임 복제 — 사용법은 SKILL.md. 예: python3 -I scripts/clone.py clip.mp4 --out out/"""
import argparse, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tmc.clone import run

ap = argparse.ArgumentParser(description='자막 움직임 → 포테 스튜디오 꾸밈 파일(.potelook.json)')
ap.add_argument('clip')
ap.add_argument('--box', help='글자 영역 x,y,w,h (원본 화소)')
ap.add_argument('--start', type=float); ap.add_argument('--end', type=float)
ap.add_argument('--kind', default='auto', choices=['auto', 'in', 'loop', 'out'])
ap.add_argument('--fill', help='글자 색 힌트 #rrggbb')
ap.add_argument('--name', help='꾸밈·움직임 이름')
ap.add_argument('--out', default='tmc-out')
a = ap.parse_args()
box = tuple(float(x) for x in a.box.split(',')) if a.box else None
run(a.clip, box, a.start, a.end, a.kind, a.fill, a.out, a.name)
