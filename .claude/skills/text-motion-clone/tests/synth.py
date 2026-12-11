"""정답을 아는 합성 클립 만들기: 포테 스튜디오 앱 엔진(renderSeq)으로 글자 움직임을 그려 MP4로.
dist/v2/index.html (node build.mjs)이 있어야 해요. 실제 MV 클립은 쓰지 않아요.

render_frames(page, over, w, h, fps, dur, bg) → [프레임 RGB bytes] 그리고 같은 페이지로 꾸밈 파일을 다시 그려 비교할 때도 써요.
"""
import base64, json, os, subprocess, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
PAGE = 'file://' + os.path.join(REPO, 'dist', 'v2', 'index.html')

# 글자 하나를 얹은 장면을 t초마다 그려 RGB 화소를 base64로
JS = """(([over, w, h, ts, bg, motions]) => { const P = __potato; if (motions) { P.state.project.motions = motions; P.video.fxLib(); P.motion.registerMotions(); }
  const s = { id: 'q', scenes: [{ id: 'z', dur: 999 }], overs: [{ id: 'o', t0: 0, dur: over.dur || 999, x: 50, y: 50, ...over }], caps: [], fx: [], bg };
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true });
  return ts.map(t => { P.video.renderSeq(g, s, t, w, h); const d = g.getImageData(0, 0, w, h).data, o = new Uint8Array(w * h * 3); for (let i = 0, j = 0; i < d.length; i += 4) { o[j++] = d[i]; o[j++] = d[i + 1]; o[j++] = d[i + 2]; }
    let b = ''; for (let i = 0; i < o.length; i += 0x8000) b += String.fromCharCode.apply(null, o.subarray(i, i + 0x8000)); return btoa(b); }); })"""


def open_app(pw):
    br = pw.chromium.launch(channel='chrome')
    page = br.new_page(viewport={'width': 800, 'height': 600})
    page.goto(PAGE); page.click('text="예"')
    page.wait_for_function("!!(window.__potato && __potato.video && __potato.motion)")
    page.evaluate("document.fonts.ready"); page.wait_for_timeout(300)
    return br, page


def render(page, over, w, h, ts, bg='#202830', motions=None):
    for _ in range(2):   # 글꼴이 늦게 들어오면 처음 그림이 달라서 한 번 더
        out = page.evaluate(JS, [over, w, h, ts[:1], bg, motions]); page.wait_for_timeout(150)
    out = []
    for i in range(0, len(ts), 20):
        out += page.evaluate(JS, [over, w, h, ts[i:i + 20], bg, motions])
    return [base64.b64decode(b) for b in out]


def write_mp4(frames, w, h, fps, path):
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '%dx%d' % (w, h), '-r', str(fps), '-i', '-',
                          '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv444p', path], stdin=subprocess.PIPE)
    for f in frames:
        p.stdin.write(f)
    p.stdin.close(); p.wait()
    assert p.returncode == 0


def make_clip(page, over, path, w=640, h=360, fps=30, dur=2.0, bg='#202830', motions=None):
    ts = [i / fps for i in range(int(round(dur * fps)))]
    write_mp4(render(page, over, w, h, ts, bg, motions), w, h, fps, path)
    return ts
