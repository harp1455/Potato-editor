"""영상 읽기: ffprobe로 정보, ffmpeg로 구간의 모든 프레임을 원본 fps 그대로 (자른 영역만, 긴 쪽 640px 이하)."""
import json, subprocess
import numpy as np


def probe(path):
    j = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                                            'stream=width,height,r_frame_rate,avg_frame_rate,nb_frames:format=duration', '-of', 'json', path]))
    s = j['streams'][0]
    num, den = (s.get('avg_frame_rate') or s.get('r_frame_rate') or '30/1').split('/')
    fps = float(num) / float(den) if float(den) else 30.0
    if not fps or fps > 240:
        num, den = s['r_frame_rate'].split('/'); fps = float(num) / float(den)
    return {'w': int(s['width']), 'h': int(s['height']), 'fps': fps, 'dur': float(j['format'].get('duration') or 0)}


def frame_times(path, start=None, end=None):
    """프레임마다 실제 시각 (프레임 간격이 일정하지 않은 영상도)."""
    cmd = ['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'csv=p=0']
    if start is not None or end is not None:
        cmd += ['-read_intervals', '%s%%%s' % ('' if start is None else start, '' if end is None else '+%f' % (end - (start or 0)) if end is not None else '')]
    out = subprocess.check_output(cmd + [path]).decode().split()
    ts = sorted(float(x.strip(',')) for x in out if x.strip(',') not in ('', 'N/A'))
    if start is not None:
        ts = [t for t in ts if t >= start - 1e-6]
    if end is not None:
        ts = [t for t in ts if t <= end + 1e-6]
    return ts


def read_frames(path, info, start=None, end=None, box=None, maxside=640):
    """box = (x, y, w, h) 원본 화소. 돌려주는 것: (프레임들 [N,H,W,3] float32 0~1, 줄인 배율, 자른 상자)."""
    x, y, w, h = box or (0, 0, info['w'], info['h'])
    x = max(0, int(x)); y = max(0, int(y)); w = int(min(w, info['w'] - x)); h = int(min(h, info['h'] - y))
    w -= w % 2; h -= h % 2
    k = min(1.0, maxside / max(w, h)); ow = max(2, int(round(w * k / 2)) * 2); oh = max(2, int(round(h * k / 2)) * 2)
    vf = 'crop=%d:%d:%d:%d,scale=%d:%d:flags=area' % (w, h, x, y, ow, oh)
    cmd = ['ffmpeg', '-v', 'error']
    if start is not None:
        cmd += ['-ss', '%f' % start]
    cmd += ['-i', path]
    if end is not None:
        cmd += ['-t', '%f' % (end - (start or 0))]
    cmd += ['-vf', vf, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']
    raw = subprocess.check_output(cmd)
    n = len(raw) // (ow * oh * 3)
    fr = np.frombuffer(raw[:n * ow * oh * 3], np.uint8).reshape(n, oh, ow, 3).astype(np.float32) / 255.0
    return fr, (ow / w), (x, y, w, h)
