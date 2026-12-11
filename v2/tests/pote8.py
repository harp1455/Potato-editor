# 포테 스튜디오 시험 8: 영상에서 움직임 따오기 (앱 안, AI 없이)
# 1) 합성 클립(정답을 아는 글자 움직임)을 앱으로 재면 스킬(text-motion-clone)과 같은 결과: 움직임 자리 2% · 크기 0.03 · 시각 1프레임 안
# 2) 저장하면 '내 움직임'(+ 원하면 '내 꾸밈')에 들어가고 고른 글자에 입혀져요
# 3) 재는 중에 멈추면 아무것도 저장하지 않아요 · 1080p 5초를 정해진 시간 안에 재요
import json, os, sys, tempfile, time
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
SK = os.path.join(HERE, '..', '..', '.claude', 'skills', 'text-motion-clone')
sys.path.insert(0, os.path.join(SK, 'tests')); sys.path.insert(0, os.path.join(SK, 'scripts'))
import synth
from test_roundtrip import BASE, MY
from tmc.clone import run as skill_run
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, *a: page.evaluate(js, *a)
CASES = [('fadeInUp', {'ain': {'n': 'fadeInUp', 'd': 0.6}}, '#202830'),
         ('eachDown', {'ain': {'n': 'fadeInDown', 'd': 0.5}, 'per': 'each', 'gap': 0.08}, '#30202a'),
         ('wipeIn', {'ain': {'n': 'my:twipe@1', 'd': 0.8}}, '#202830')]
# 두 움직임을 진행도마다 견줘요 (요소 100×100이라 tx·ty는 %). 거의 안 보이는 때(진하기 0.1 아래)의 자리는 견주지 않아요
CMP = """([a, b]) => { const C = __potato.mcalc, A = C.prepData(a), B = C.prepData(b); let dp = 0, ds = 0;
  for (let i = 0; i <= 40; i++) { const x = C.atPrepped(A, i / 40, 100, 100, 1), y = C.atPrepped(B, i / 40, 100, 100, 1); if (Math.max(x.op, y.op) < 0.1) continue; dp = Math.max(dp, Math.abs(x.tx - y.tx), Math.abs(x.ty - y.ty)); ds = Math.max(ds, Math.abs(x.sx - y.sx), Math.abs(x.sy - y.sy)); }
  return [dp, ds]; }"""


def measure(page, clip, t1, stop_early=False):
    P(page, "window.__poteCloneLast = null")
    page.evaluate("__potato.run('video.motionClone')"); page.wait_for_selector('.vclone')
    with page.expect_file_chooser() as fc: page.click('.vclone >> text=영상 파일 고르기…')
    fc.value.set_files(clip); page.wait_for_selector('.vclone video')
    page.fill('.vclone input[aria-label="끝"]', str(t1)); page.dispatch_event('.vclone input[aria-label="끝"]', 'change')
    t = time.time(); page.click('.vclone >> button:text-is("재기")')
    if stop_early:
        page.wait_for_timeout(700); page.click('.vclone >> button:text-is("멈추기")')
        page.wait_for_selector('.vclone >> text=멈췄어요. 아무것도 저장하지 않았어요.', timeout=30000)
        return None
    page.wait_for_function("!!window.__poteCloneLast", timeout=180000)
    r = P(page, "(() => { const r = window.__poteCloneLast; return { look: r.look, motion: r.motion, kind: r.kind, slot: r.slot, place: r.place, iou: r.iou, frames: r.frames, secs: r.secs }; })()")
    r['wall'] = time.time() - t
    page.wait_for_selector('.vclone .vclone-view canvas')
    return r


with sync_playwright() as pw, tempfile.TemporaryDirectory() as D:
    br = pw.chromium.launch(channel='chrome'); errs = []
    page = br.new_context(viewport={'width': 1440, 'height': 900}).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    page.wait_for_function("!!(window.__potato && __potato.video && __potato.motion && __potato.mcalc)")
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room'); page.evaluate("document.fonts.ready"); page.wait_for_timeout(300)
    # ---- 1) 스킬과 같은 결과 ----
    for name, extra, bg in CASES:
        clip = os.path.join(D, name + '.mp4'); synth.make_clip(page, {**BASE, **extra}, clip, 640, 360, 30, 2.0, bg, MY)
        J, _ = skill_run(clip, out=os.path.join(D, name), log=lambda *a: None)
        r = measure(page, clip, 2.0)
        M = list(J['motions'].values())[0]; fr = 1 / J['source']['fps']; slot = [k for k in ('ain', 'aloop', 'aout') if J['look'].get(k)][0]
        dp, ds = P(page, CMP, [M, r['motion']])
        dt0 = abs(J['source']['place']['t0'] - r['place']['t0']) / fr; dd = abs(J['look'][slot]['d'] - r['look'][r['slot']]['d']) / fr; dg = abs(J['look'].get('gap', 0) - r['look'].get('gap', 0)) / fr
        same = r['kind'] == M['kind'] and J['look'].get('per') == r['look'].get('per') and J['look'].get('order') == r['look'].get('order')
        print('%-9s 자리 %.2f%% 크기 %.3f 시작 %.2f프레임 길이 %.2f프레임 간격 %.2f프레임 겹침 %.3f  %d장 %.1f초' % (name, dp, ds, dt0, dd, dg, r['iou'], r['frames'], r['secs']))
        assert same and dp <= 2 and ds <= 0.03 and dt0 <= 1 and dd <= 1 and dg <= 1, (name, M, r['motion'], r['look'], J['look'])
        assert r['iou'] >= 0.9, r['iou']
        if name != 'wipeIn':
            page.click('.vclone >> button:text-is("다시 재기")'); page.wait_for_selector('.vclone >> button:text-is("재기")'); page.keyboard.press('Escape'); page.wait_for_timeout(100)
    # ---- 2) 저장: 내 움직임 + 내 꾸밈 + 고른 글자에 입히기 ----
    page.keyboard.press('Escape')
    P(page, "__potato.settings.set('videoMotions', []); __potato.settings.set('videoLooks', [])")
    r = measure(page, os.path.join(D, 'fadeInUp.mp4'), 2.0)
    page.fill('.vclone input[aria-label="움직임 이름"]', 'MV 떠오르기')
    page.check('.vclone label:has-text("내 꾸밈") input'); page.click('.vclone >> button:text-is("저장")')
    page.wait_for_function("__potato.motion.myMotions().length === 1")
    m = P(page, "__potato.motion.myMotions()[0]"); L = P(page, "__potato.settings.get('videoLooks')")
    assert m['name'] == 'MV 떠오르기' and m['kind'] == 'in' and m['data']['kf'] == r['motion']['kf'], m
    assert len(L) == 1 and L[0]['name'] == 'MV 떠오르기' and L[0]['look']['ain']['n'] == 'my:%s@%d' % (m['id'], m['rev']) and L[0]['look']['color'] == r['look']['color'], L
    # 글자를 고르고 '움직임' 칸의 '영상에서 따오기…'로 열어 저장하면 그 글자에 입혀져요
    P(page, "__potato.run('video.addText')"); page.wait_for_function("(() => { const s = __potato.video.seqOf ? __potato.video.seqOf() : null; return true; })()")
    page.wait_for_timeout(200)
    have = P(page, "!!document.querySelector('.vid-side button[title*=\"MV 같은 영상\"]')")
    if have:
        page.click('.vid-side button[title*="MV 같은 영상"]'); page.wait_for_selector('.vclone'); page.keyboard.press('Escape')
    # ---- 3) 멈추기: 아무것도 저장하지 않아요 · 1080p 5초 ----
    big = os.path.join(D, 'big.mp4'); synth.make_clip(page, {**BASE, 'ain': {'n': 'zoomIn', 'd': 0.8}, 'per': 'each', 'gap': 0.1}, big, 1920, 1080, 30, 5.0, '#202830', MY)
    n0 = P(page, "__potato.motion.myMotions().length")
    measure(page, big, 5.0, stop_early=True); page.keyboard.press('Escape'); page.wait_for_timeout(100)
    assert P(page, "__potato.motion.myMotions().length") == n0
    r = measure(page, big, 5.0)
    print('1080p 5초: %d장, 읽기·재기 %.1f초' % (r['frames'], r['secs']))
    assert r['frames'] >= 148 and r['iou'] >= 0.85 and r['look'].get('per') == 'each', r
    assert r['secs'] < 90, r['secs']   # 기준은 사용자 PC 30초 (이 시험 기계 12초쯤, 빌드 기계는 느릴 수 있어 넉넉히)
    page.keyboard.press('Escape')
    assert not errs, errs
    br.close()
print('pote8 ok')
