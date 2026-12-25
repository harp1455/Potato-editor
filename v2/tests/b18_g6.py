"""beta.17 검수 고침 시험 (영상 작업실·MV 꾸미기 모음 묶음): 14·23·25·34·36·61·68·80·91·94·100번
A. 소리: 열 수 없는 소리 파일은 넣지 않고 알려요(36) · 소리 칸 '시작 … 초'가 '크기'를 덮지 않아요(80)
   MP4 알림은 실제로 섞인 소리를 보고 알려요(14) · MP4 용량 맞추기가 안 되면 MP4 창에 있는 것만 말해요(94)
B. 영상 클립 내보내기: 클립을 처음부터 차례로 풀어 써서 빨라지고, 그린 화면은 예전(장마다 옮겨 찾기)과 같아요(25)
C. MV 꾸미기 모음: 연출 이름의 번호(01 ·)를 뺐어요(100) · 첫소리는 낱말 안에서만, 이름이 맞는 것을 맨 위에, 영어 찾는 말(34)
   한글을 치는 중에도 찾아요(61) · 효과(눈·하트) 묶음(23, 'BL'은 낱말이 통째로 맞는 하트·설렘이 먼저) · 키보드(화살표·Tab 자리)·눌림 표시·움직임 줄이기(68) · 안내 문구(91)
D. 2차 검수에서 찾은 것: 얹는 영상의 '앞 자르기'가 아래 '시간'의 '시작'과 같은 이름이 아니에요(80 고친 뒤) ·
   영상 풀기가 오류 없이 멈춰도 내보내기가 끝나고(그 클립만 예전 방법으로), '멈추기'가 바로 들어요(25 고친 뒤)"""
import base64, math, os, struct, sys, tempfile, time, wave
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
D = tempfile.mkdtemp()
SQ = '__potato.state.project.sequences[0]'
FAIL = []


def ok(c, what, *more):   # 하나가 틀려도 끝까지 보고 마지막에 한꺼번에 알려요
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:500] for m in more]), flush=True)
    if not c: FAIL.append(what)


WAV = os.path.join(D, '삐.wav'); _w = wave.open(WAV, 'wb'); _w.setnchannels(1); _w.setsampwidth(2); _w.setframerate(8000); _w.writeframes(b''.join(struct.pack('<h', int(8000 * math.sin(i / 8))) for i in range(16000))); _w.close()
BAD = os.path.join(D, '고장.mp3'); open(BAD, 'wb').write(bytes((i * 73 + 11) % 256 for i in range(6000)))   # 소리 파일처럼 생긴 이름의 아무 바이트
PIC = """async () => { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); g.fillStyle = '#31203f'; g.fillRect(0, 0, 640, 360);
  g.fillStyle = '#e7a3c4'; g.fillRect(80, 60, 240, 220); g.fillStyle = '#fff2d0'; g.fillRect(380, 120, 180, 180);
  const b = await new Promise(r => c.toBlob(r)); await __potato.image.importFiles([new File([b], 'base.png', { type: 'image/png' })], { asNew: true }); }"""
# 장 번호를 흰·검 네모 7개(2진수)로 그린 3초짜리 영상 (기준 장면은 맨 앞 하나만: 예전 방법이 가장 느린 모양)
CLIP = """async () => { const W = 320, H = 180, N = 90, fps = 30; let cfg = null;
  for (const codec of ['avc1.42001f', 'avc1.4d401f', 'avc1.640028']) { const c = { codec, width: W, height: H, bitrate: 1500000, framerate: fps, avc: { format: 'avc' } }; try { if ((await VideoEncoder.isConfigSupported(c)).supported) { cfg = c; break; } } catch (_) {} }
  const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H, frameRate: fps }, fastStart: 'in-memory' });
  let err = null; const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { err = e; } }); enc.configure(cfg);
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d');
  for (let i = 0; i < N; i++) { g.fillStyle = `hsl(${i * 7 % 360},55%,40%)`; g.fillRect(0, 0, W, H); for (let k = 0; k < 7; k++) { g.fillStyle = (i >> k) & 1 ? '#fff' : '#000'; g.fillRect(k * 44 + 6, 6, 32, 28); }
    g.fillStyle = '#ffe24a'; g.fillRect((i * 3) % (W - 20), 110, 20, 20);
    const f = new VideoFrame(c, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) }); enc.encode(f, { keyFrame: i === 0 }); f.close(); }
  await enc.flush(); if (err) throw err; muxer.finalize(); return __potato.video.addFiles([new File([muxer.target.buffer], '번호.mp4', { type: 'video/mp4' })]); }"""
# 내보낼 때처럼 그린 화면 둘(예전 방법·새 방법)을 견줘요: 장 번호(네모 7개)와 화소 차이
CMP = """async ([times]) => { const V = __potato.video, w = 320, h = 180;
  const idx = d => { let v = 0; for (let k = 0; k < 7; k++) { const x = k * 44 + 22, y = 20; if (d.data[(y * w + x) * 4] > 128) v |= 1 << k; } return v; };
  let t0 = performance.now(); const B = await V.exportFrames(times, w, h, true); const tb = performance.now() - t0;
  t0 = performance.now(); const A = await V.exportFrames(times, w, h, false); const ta = performance.now() - t0;
  let maxd = 0; const ia = A.map(idx), ib = B.map(idx);
  for (let i = 0; i < times.length; i++) if (ia[i] === ib[i]) { const a = A[i].data, b = B[i].data; for (let j = 0; j < a.length; j++) if ((j & 3) !== 3) maxd = Math.max(maxd, Math.abs(a[j] - b[j])); }
  return { ta, tb, ia, ib, maxd }; }"""
PAINTED = """sel => [...document.querySelectorAll(sel)].map(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, s = new Set(); for (let i = 0; i < d.length; i += 4 * 37) s.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); return s.size; })"""
DLG = '.dlg.mvk-dlg'
NAMES = "() => [...document.querySelectorAll('.dlg.mvk-dlg .vid-trt span')].map(s => s.textContent)"
BIG = "(() => { const c = document.querySelector('.dlg.mvk-dlg .vid-trbig'); return [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data].reduce((a, x) => (a * 31 + x) >>> 0, 0); })()"


def boot(br, **kw):
    ctx = br.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True, **kw); page = ctx.new_page(); page.set_default_timeout(20000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="아니요"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.video && __potato.enc")
    page.evaluate(PIC); page.wait_for_function('__potato.state.project.media.length === 1')
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    page.click('.media >> text="base.png"'); page.click('.vid-bar >> text=고른 그림 넣기'); page.wait_for_function(SQ + '.scenes.length === 1')
    return ctx, page


def sounds(br):
    print('A. 소리 (36·80·14·94)')
    ctx, page = boot(br); P = lambda js, a=None: page.evaluate(js, a)
    toasts = lambda: ' '.join(page.locator('.toast').all_inner_texts())
    hush = lambda: P("document.querySelectorAll('.toast').forEach(t => t.remove())")
    P("() => { const s = __potato.video.seqOf(); s.w = 320; s.h = 180; s.scenes[0].dur = 1; __potato.store.commit('준비'); }")
    # ---- 36: 열 수 없는 소리 파일 ----
    n = P("async () => { const b = new Blob([new Uint8Array(6000).map((_, i) => (i * 73 + 11) % 256)], { type: 'audio/mpeg' }); return __potato.video.addSounds([{ blob: b, name: '고장.mp3', t0: 0 }]); }")
    ok(n == 0 and not P("(%s.audios || []).length" % SQ), '열 수 없는 소리는 소리 줄에 넣지 않아요', n)
    ok("'고장.mp3'은 열 수 없는 소리 파일" in toasts(), '열 수 없다고 알려 줘요', toasts())
    ok(any('고장.mp3' in r['msg'] for r in P("JSON.parse(localStorage.getItem('pote.errlog') || '[]')")), '오류 기록에도 남아요')
    hush()
    with page.expect_file_chooser() as fc: P("__potato.run('video.audio')")
    fc.value.set_files(BAD); page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.innerText.includes('열 수 없는'))")
    ok(not P("(%s.audios || []).length" % SQ) and '재생하면 같이 들려요' not in toasts(), "'소리 파일 넣기'로 골라도 넣지 않고, '같이 들려요'라고 하지 않아요", toasts())
    hush()
    with page.expect_file_chooser() as fc: P("__potato.run('video.audio')")
    fc.value.set_files(WAV); page.wait_for_function("(%s.audios || []).length === 1" % SQ)
    ok("'삐.wav' 파일을 넣었어요" in toasts(), '열리는 소리는 그대로 넣어요', toasts())   # 토씨가 이름 끝소리와 상관없게 '파일을' (검수 96)
    page.wait_for_timeout(300)
    wave_px = P(PAINTED, '.vid-side canvas.wave')
    ok(wave_px and wave_px[0] > 1, '파형이 그려져요 (넣을 때 풀어 본 것을 그대로 써요)', wave_px)
    # ---- 80: '시작 … 초'와 '크기'가 겹치지 않아요 ----
    box = P("""(() => { const i = document.querySelector('.vid-side input[aria-label="영상의 몇 초부터 나올지 (초)"]'); if (!i) return null; const f = i.closest('.field'), u = f.querySelector('.field-unit'), n = f.querySelector('.field-name'), next = f.nextElementSibling;
      const nx = next && next.querySelector('.field-name'); return { name: n.textContent, unit: u.textContent, ur: u.getBoundingClientRect().right, uw: u.scrollWidth, ucw: u.clientWidth, nl: nx ? nx.getBoundingClientRect().left : 1e9, nn: nx ? nx.textContent : '' }; })()""")
    ok(box and box['name'] == '시작' and box['unit'] == '초' and box['nn'] == '크기', "소리 칸: '시작 … 초' 옆에 '크기'", box)
    ok(box and box['ur'] <= box['nl'] + 0.5 and box['uw'] <= box['ucw'] + 1, "'초'가 칸 밖으로 넘쳐 '크기'를 덮지 않아요", box)
    ok(not page.locator('.vid-side .field-unit:text-is("초부터")').count(), "소리 칸에 넘치는 '초부터' 단위가 없어요")

    def export(fmt='영상 (MP4)'):
        hush(); page.click('.vid-bar >> text=내보내기'); page.wait_for_selector('.dlg >> text=영상 내보내기'); page.click('.choice-item >> text=' + fmt)
        with page.expect_download(timeout=120000) as dl: page.click('.dlg-foot >> text=내보내기')
        p = os.path.join(D, 'out.bin'); dl.value.save_as(p)
        page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.innerText.includes('내보냈어요'))", timeout=30000)
        return open(p, 'rb').read(), toasts()
    # ---- 14: 실제로 섞인 소리를 보고 알려요 ----
    info = P("async () => { const i = {}; const b = await __potato.video.mixAudio(__potato.video.seqOf(), 1, i); return [!!b, i.n, i.bad]; }")
    ok(info == [True, 1, []], '섞을 때 센 것: 소리 1개, 열 수 없던 것 없음', info)
    f, t = export()
    ok(b'soun' in f and '소리도 넣었어요' in t, "소리를 넣으면 파일에 소리가 있고 '소리도 넣었어요'", t)
    P("() => { %s.audios[0].mute = true; __potato.store.commit('끄기'); }" % SQ)
    f, t = export()
    ok(b'soun' not in f and '소리 없이 화면만 저장했어요' in t and '소리도 넣었어요' not in t, "소리를 모두 꺼 두면 '소리 없이 화면만 저장했어요' (파일에도 소리 없음)", t)
    # 예전 작업에 남은 열 수 없는 소리 (넣을 때 막기 전에 들어간 것)
    P("async () => { await __potato.store.idb.put('blobs', 'aud:old', new Blob([new Uint8Array(4000).fill(7)], { type: 'audio/mpeg' })); const s = __potato.video.seqOf(); s.audios[0].mute = false; s.audios.push({ id: 'old', name: '옛 소리.mp3', vol: 1, t0: 0, from: 0 }); __potato.store.commit('옛 소리'); }")
    f, t = export()
    ok(b'soun' in f and '소리도 넣었어요' in t and "'옛 소리.mp3'은 열 수 없는 소리 파일이라 빠졌어요" in t, '열 수 없는 소리가 섞여 있으면 빠졌다고 알려요', t)
    P("() => { const s = __potato.video.seqOf(); s.audios.shift(); __potato.store.commit('빼기'); }")
    f, t = export()
    ok(b'soun' not in f and '소리 없이 화면만 저장했어요' in t and '옛 소리.mp3' in t, '열 수 없는 소리만 있으면 화면만 저장했다고 알려요', t)
    # ---- 94: MP4 용량 맞추기가 안 되면 MP4 창에 있는 것만 말해요 ----
    P("() => { const s = __potato.video.seqOf(); s.audios = []; __potato.store.commit('빼기'); const v = __potato.settings.get('videoExport') || {}; __potato.settings.set('videoExport', { ...v, fmt: 'mp4', mp4: { ...(v.mp4 || {}), mb: 0.001 } }); }")
    f, t = export()
    ok('0.001MB보다 커요' in t and '크기(해상도)를 낮추거나 영상 길이를 줄여 보세요' in t and '초당 장 수' not in t, "MP4는 '초당 장 수'를 말하지 않아요", t)
    page.click('.vid-bar >> text=내보내기'); page.wait_for_selector('.dlg >> text=영상 내보내기'); page.click('.choice-item >> text=영상 (MP4)')
    ok(not page.locator('.dlg select[aria-label="초당 장 수"]').count(), "MP4 창에는 '초당 장 수'가 없어요 (그래서 알림에서도 빼요)")
    page.keyboard.press('Escape')
    ok(not page.errs, '화면 오류 없음', page.errs); ctx.close()


def clips(br):
    print('B. 영상 클립 내보내기 (25, 14)')
    ctx, page = boot(br); P = lambda js, a=None: page.evaluate(js, a)
    toasts = lambda: ' '.join(page.locator('.toast').all_inner_texts())
    P("() => { const s = __potato.video.seqOf(); s.w = 320; s.h = 180; s.fps = 30; s.scenes = []; __potato.store.commit('비우기'); }")
    P(CLIP); page.wait_for_function(SQ + ".scenes.length === 1 && !!%s.scenes[0].clip" % SQ, timeout=30000)
    P("() => { const s = __potato.video.seqOf(); s.fps = 30; s.w = 320; s.h = 180; }")
    ok(P(SQ + '.scenes[0].dur') >= 2.9, '번호 영상 3초가 클립 장면으로', P(SQ + '.scenes[0].dur'))
    # 장 가운데 시각: 두 방법 모두 같은 장을 고르니 화소까지 같아야 해요
    r = P(CMP, [[(i + 0.5) / 30 for i in range(88)]])
    ok(r['ib'] == list(range(88)), '새 방법: 장 가운데 시각마다 그 장 (0~87)', r['ib'][:20])
    diff = [(i, a, b) for i, (a, b) in enumerate(zip(r['ia'], r['ib'])) if a != b]
    print('    (장 가운데 시각에 예전 방법이 옆 장을 보여 준 곳 %d곳: %s)' % (len(diff), diff[:6]))
    ok(len(diff) <= len(r['ib']) // 5, '예전 방법과 대부분 같은 장 (예전 방법은 컴퓨터가 바쁘면 가끔 옆 장을 보여 줘요: 그곳도 새 방법이 맞는 장)', diff)
    ok(r['maxd'] <= 2, '같은 장이면 그린 화면의 화소가 같아요 (색·크기·자리)', r['maxd'])
    print('    시간: 예전 %.0fms → 새 방법 %.0fms' % (r['ta'], r['tb']))
    ok(r['tb'] < r['ta'], '새 방법이 더 빨라요 (기준 장면이 하나뿐인 영상)', r['ta'], r['tb'])
    # 장이 바뀌는 바로 그 시각: 새 방법은 늘 그 장 (예전에는 1백만분의 1초 아래로 버려서 앞 장이 나올 때가 있었어요)
    r2 = P(CMP, [[i / 30 for i in range(88)]])
    ok(r2['ib'] == list(range(88)), '장이 바뀌는 시각에도 그 장을 써요 (장이 겹치거나 빠지지 않아요)', r2['ib'][:20])
    print('    (예전 방법이 앞 장을 쓴 시각 %d곳)' % sum(1 for i, a in enumerate(r2['ia']) if a != i))
    # 내보내기 창으로: 소리 없는 영상 클립만 → '소리 없이 화면만' (14)
    P("document.querySelectorAll('.toast').forEach(t => t.remove())")
    page.click('.vid-bar >> text=내보내기'); page.wait_for_selector('.dlg >> text=영상 내보내기'); page.click('.choice-item >> text=영상 (MP4)')
    t0 = time.time()
    with page.expect_download(timeout=120000) as dl: page.click('.dlg-foot >> text=내보내기')
    p = os.path.join(D, 'clip.mp4'); dl.value.save_as(p); page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.innerText.includes('내보냈어요'))")
    data = open(p, 'rb').read()
    ok(b'avc1' in data and b'soun' not in data and '소리 없이 화면만 저장했어요' in toasts() and '소리도 넣었어요' not in toasts(), "소리 없는 클립만이면 '소리 없이 화면만 저장했어요'", toasts())
    print('    MP4 내보내기 %.1f초' % (time.time() - t0))
    # 움짤 예상 용량(작게 그려 보며 세기)도 같은 방법으로
    page.click('.vid-bar >> text=내보내기'); page.wait_for_selector('.dlg >> text=영상 내보내기'); page.click('.choice-item >> text=움짤 (GIF)')
    page.click('.dlg >> text=예상 용량 보기'); page.wait_for_function("(document.querySelector('.vid-est') || {}).textContent && document.querySelector('.vid-est').textContent.includes('예상 약')", timeout=60000)
    ok('장)' in page.locator('.vid-est').inner_text(), '움짤 예상 용량도 재요', page.locator('.vid-est').inner_text())
    page.keyboard.press('Escape')
    ok(P("__potato.video.mediaCache().clips") == 1, '내보낸 뒤 클립은 하나만 들고 있어요')
    ok(not page.errs, '화면 오류 없음', page.errs); ctx.close()


def deck(br, calm=False):
    print('C. MV 꾸미기 모음 (100·34·61·23·68·91)' if not calm else 'C2. 움직임 줄이기 (68)')
    ctx, page = boot(br, **({'reduced_motion': 'reduce'} if calm else {})); P = lambda js, a=None: page.evaluate(js, a)
    P("__potato.video.addTextOver({ text: '잔광이 머무는 밤', x: 50, y: 40, fs: 11, ain: null, color: '#fff9ee' })")
    P("() => { const s = __potato.video.seqOf(); s.overs[0].t0 = 0; s.overs[0].dur = 3; s.overs.push({ id: 'pic', t0: 0, dur: 3, x: 50, y: 72, size: 24, opacity: 1, mediaId: s.scenes[0].mediaId }); s.scenes[0].dur = 3; __potato.store.commit('준비'); __potato.video.seek(0); }")
    def openDeck(layer='over0'):
        if layer == 'pic': P("__potato.video.focusItem('over', 'pic', false)")
        else: P("__potato.video.focusItem('over', %s.overs[0].id, false)" % SQ)
        P("__potato.run('video.mvDeck')"); page.wait_for_selector(DLG); page.wait_for_timeout(150)
        return page.locator(DLG)
    def close(): page.keyboard.press('Escape'); page.wait_for_function("!document.querySelector('.dlg.mvk-dlg')")
    go = lambda t: (page.click('%s .mvk-tab[data-tab="%s"]' % (DLG, t)), page.wait_for_timeout(120))
    tile = lambda name: page.locator(DLG + ' .vid-trt').filter(has=page.locator('span:text-is("%s")' % name))
    if calm:
        ok(P("document.documentElement.hasAttribute('data-calm')"), '움직임 줄이기가 켜졌어요')
        page.mouse.move(3, 3)   # 창이 열릴 때 마우스가 칸 위에 있으면 그 칸을 한 번 보여 줘요 (그래서 창 밖에 둬요)
        d = openDeck(); page.wait_for_timeout(400)
        hs = []
        for _ in range(5): hs.append(P(BIG)); page.wait_for_timeout(250)
        ok(len(set(hs)) == 1, '움직임 줄이기면 큰 미리 보기가 멈춰 있어요', hs)
        ok(d.locator('button:text-is("▶ 한 번 보기")').is_visible(), "'한 번 보기' 단추가 보여요")
        tile('글자 · 통통 튀어나오기').hover(); page.wait_for_timeout(100); a = P(BIG); page.wait_for_timeout(350); b = P(BIG)
        ok(a != b, '칸에 올리면 한 번 움직여 보여요')
        a, b, end = None, P(BIG), time.time() + 12
        while a != b and time.time() < end: page.wait_for_timeout(500); a, b = b, P(BIG)
        ok(a == b, '한 번 보여 준 뒤에는 다시 멈춰요')
        d.locator('button:text-is("▶ 한 번 보기")').click(); page.wait_for_timeout(100); a = P(BIG); page.wait_for_timeout(350); b = P(BIG)
        ok(a != b, "'한 번 보기'를 누르면 다시 한 번 움직여요")
        close(); ok(not page.errs, '화면 오류 없음', page.errs); ctx.close(); return
    # ---- 100: 연출 이름 앞의 뜻 없는 번호 ----
    names = P("__potato.video.cues().map(r => r[1])")
    import re
    ok(len(names) == 60 and not [n for n in names if re.match(r'^\d', n)], "연출 이름에 '01 ·' 같은 번호가 없어요", [n for n in names if re.match(r'^\d', n)][:5])
    ok(all(re.match(r'^(글자|공통|그림) · ', n) for n in names) and len(set(names)) == 60, "앞머리는 '글자 ·'·'공통 ·'·'그림 ·' (쓰는 대상), 이름은 모두 달라요", [n for n in names if not re.match(r'^(글자|공통|그림) · ', n)][:5])
    rows = P("__potato.video.cues().filter(r => /^(글자|공통|그림) · /.test(r[1])).map(r => [r[1].split(' · ')[0], r[3]])")
    ok(all({'글자': 'text', '공통': 'both', '그림': 'image'}[a] == b for a, b in rows), '앞머리가 쓰는 대상과 맞아요')
    d = openDeck(); q = d.get_by_label('꾸미기 찾기'); fill = lambda v: (q.fill(v), page.wait_for_timeout(140), P(NAMES))[2]
    secs = lambda: d.locator('.mvk-sec').all_inner_texts()
    # ---- 34: 첫소리는 낱말 안에서만, 이름이 맞는 것은 맨 위에 ----
    got = fill('ㅌㅌ')
    ok('글자 · 통통 튀어나오기' in got and '한 글자씩 통통' in got, "'ㅌㅌ'로 '통통'을 찾아요", got)
    ok(not [n for n in ['흑백 · 이중 액자', '보랏빛 비네트', '로즈 · 민트 분할색', '먹빛 대비', '두 색 분할'] if n in got], "'색감 필터 톤'처럼 낱말을 넘어 맞는 엉뚱한 것은 안 나와요", got)
    ok(secs()[:1] and secs()[0].startswith('이름이 맞는 것'), '이름이 맞는 것이 맨 위 줄에', secs())
    got = fill('ㄴㅇ')
    ok(got and got[0] == '네온 사인', "'ㄴㅇ'의 맨 앞은 '네온 사인'", got[:6])
    got = fill('글리치')
    ok(got[:1] == ['글리치'] and '공통 · 어긋나는 신호' in got and got.index('공통 · 어긋나는 신호') > 0, "'글리치'를 다 치면 이름이 맞는 것이 먼저", got[:6])
    ok(d.locator('.mvk-grid.mixed .mvk-kind').first.is_visible(), '맨 위 줄에는 종류 이름이 보여요')
    got = fill('neon'); ok('네온 사인' in got, "영어 'neon'으로도 찾아요", got[:6])
    got = fill('glitch'); ok('글리치' in got and '공통 · 어긋나는 신호' in got, "영어 'glitch'로도 찾아요", got[:6])
    # ---- 61: 한글을 치는 중에도 ----
    for v in ['ㄴ', '네', '넹', '네오', '네온']:
        got = fill(v); ok('네온 사인' in got and not d.locator('.mvk-empty').count(), "'%s'를 치는 중에도 '네온 사인'이 나와요 (빈 문구가 깜빡이지 않아요)" % v, got[:5])
    for v in ['하', '핱', '하트']:
        got = fill(v); ok('하트' in got, "'%s'를 치는 중에도 '하트' 효과가 나와요" % v, got[:5])
    got = fill('튀어나ㅇ'); ok('글자 · 통통 튀어나오기' in got, "'튀어나ㅇ'도 '튀어나오기'로", got[:5])
    got = fill('없는말xyz'); ok(d.locator('.mvk-empty').is_visible() and '하트' in d.locator('.mvk-empty').inner_text(), '정말 없으면 알려 줘요 (예시에 하트)')
    # ---- 23: 효과 묶음 ----
    got = fill('눈'); ok('눈' in got and '눈 오는 밤' in got, "'눈'으로 눈 효과와 '눈 오는 밤' 묶음을 찾아요", got[:8])
    got = fill('하트'); ok('하트' in got and '설렘' in got, "'하트'로 하트 효과와 '설렘' 묶음을 찾아요", got[:8])
    got = fill('효과'); ok(len(got) >= 30, "'효과'로 찾으면 효과가 모두 나와요", len(got))
    got = fill('BL'); ok(set(got[:2]) == {'하트', '설렘'} and secs()[:1] == ['찾는 말이 딱 맞는 것 2가지'], "'BL'로 찾으면 찾는 말이 딱 맞는 하트·설렘이 맨 위 줄에 (blur·blinds 같은 영어 말이 든 것보다 먼저)", got[:6], secs()[:2])
    fill(''); go('fx')
    ok(secs() == ['빠른 묶음 (여러 효과를 한 번에)', '떠다니는 것', '화면 효과', '카메라 화면'], '효과 칸: 효과 넣기 창과 같은 네 묶음', secs())
    page.wait_for_timeout(1200); px = P(PAINTED, DLG + ' .vid-trt canvas')
    ok(px and sum(1 for v in px if v > 3) >= len(px) - 2, '효과 칸마다 미리보기가 그려져요', px[:10])
    tile('하트').hover(); page.wait_for_timeout(200)
    ok('지금 시각' in d.locator('.mvk-where').inner_text(), '어디에 들어가는지 알려 줘요', d.locator('.mvk-where').inner_text())
    n0 = P("(%s.fx || []).length" % SQ); tile('하트').click(); page.wait_for_timeout(200)
    ok(not page.locator(DLG).count() and P("(%s.fx || []).length" % SQ) == n0 + 1 and P("%s.fx.slice(-1)[0].kind" % SQ) == 'hearts', '누르면 창을 닫고 하트 효과를 넣어요')
    ok(P("(h => h.items[h.at].label)(__potato.store.history)") == '효과 넣기', '효과 넣기 창과 같은 기록 이름')
    P("document.activeElement && document.activeElement.blur()"); page.keyboard.press('Control+z'); page.wait_for_timeout(120)
    ok(P("(%s.fx || []).length" % SQ) == n0, '되돌리기 한 번에 빠져요')
    # ---- 68: 키보드 ----
    d = openDeck(); fill(''); go('all')
    stops = P("(() => [...document.querySelectorAll('.dlg.mvk-dlg button, .dlg.mvk-dlg input, .dlg.mvk-dlg select, .dlg.mvk-dlg [tabindex]')].filter(e => e.tabIndex >= 0 && !e.disabled && e.offsetParent).length)()")
    ok(stops <= 12, 'Tab 자리가 몇 개뿐이에요 (찾기 → 묶음 → 칸 모음 → 오른쪽 칸)', stops)
    ok(P("document.querySelectorAll('.dlg.mvk-dlg .mvk-tab[tabindex=\"0\"]').length") == 1 and P("document.querySelectorAll('.dlg.mvk-dlg .vid-trt[tabindex=\"0\"]').length") == 1, '묶음·칸 모음의 Tab 자리는 하나씩')
    ok(P("(() => { const l = document.querySelector('.dlg.mvk-dlg .mvk-list'); return l.getAttribute('role') === 'tabpanel' && !!document.getElementById(l.getAttribute('aria-labelledby')); })()"), '칸 모음은 묶음 탭의 내용(tabpanel)')
    q.focus(); page.keyboard.press('ArrowDown'); k0 = P("document.activeElement.dataset.k")
    page.keyboard.press('ArrowRight'); k1 = P("document.activeElement.dataset.k")
    tiles = P("[...document.querySelectorAll('.dlg.mvk-dlg .vid-trt')].map(t => t.dataset.k)")
    ok(k0 == tiles[0] and k1 == tiles[1], '→로 다음 칸', k0, k1)
    page.keyboard.press('ArrowLeft'); ok(P("document.activeElement.dataset.k") == tiles[0], '←로 앞 칸')
    y0 = P("document.activeElement.getBoundingClientRect().top"); page.keyboard.press('ArrowDown'); y1 = P("document.activeElement.getBoundingClientRect().top")
    ok(y1 > y0 + 10 and P("document.activeElement.classList.contains('vid-trt')"), '↓로 아래 줄 칸', y0, y1)
    page.keyboard.press('ArrowUp'); page.keyboard.press('ArrowUp')
    ok(P("document.activeElement.getAttribute('aria-label')") == '꾸미기 찾기', '맨 윗줄에서 ↑는 찾기 칸으로')
    page.keyboard.press('ArrowDown'); page.keyboard.press('End')
    ok(P("document.activeElement.dataset.k") == tiles[-1], 'End로 마지막 칸')
    P("document.querySelector('.dlg.mvk-dlg .mvk-tab[tabindex=\"0\"]').focus()"); page.keyboard.press('ArrowDown'); page.wait_for_timeout(120)
    ok(P("document.activeElement.dataset.tab") == 'fav' and P("document.querySelector('.dlg.mvk-dlg .mvk-tab.on').dataset.tab") == 'fav', '묶음은 ↓로 다음 묶음 (바로 열려요)')
    go('cue'); tile('글자 · 통통 튀어나오기').click(); page.wait_for_timeout(150)
    pr = P("[...document.querySelectorAll('.dlg.mvk-dlg .vid-trt')].map(t => [t.dataset.k, t.getAttribute('aria-pressed')])")
    ok(('cue:pop', 'true') in [tuple(x) for x in pr] and all(x[1] == 'false' for x in pr if x[0] != 'cue:pop'), "입힌 칸은 '눌림'(aria-pressed)으로 읽혀요", [x for x in pr if x[1] != 'false'])
    ok(not d.locator('button:text-is("▶ 한 번 보기")').is_visible(), "움직임 줄이기가 꺼져 있으면 '한 번 보기' 단추는 숨어요")
    close()
    # ---- 91: 안내 문구 ----
    d = openDeck('pic'); go('look')
    t = d.locator('.mvk-empty').inner_text()
    ok("'넣을 곳'을 '새 글자 얹기'로 바꾸면 보여요" in t and '위의' not in t, "안내에 '위의'가 없어요 (넓은 창에서는 오른쪽에 있어요)", t)
    close(); ok(not page.errs, '화면 오류 없음', page.errs); ctx.close()


# 영상 풀기(WebCodecs)가 오류 없이 멈춘 컴퓨터 흉내: __hang이 켜지면 풀어 낸 장을 내주지 않고, flush도 끝나지 않아요 (<video>는 그대로 돌아요)
HANG = """(() => { const R = window.VideoDecoder; if (!R) return; window.__hang = false;
  window.VideoDecoder = class extends R { constructor(init) { super({ output: f => { if (window.__hang) f.close(); else init.output(f); }, error: init.error }); }
    flush() { return window.__hang ? new Promise(() => {}) : super.flush(); } }; })()"""
CLIP64 = CLIP.replace("return __potato.video.addFiles(", "const u8 = new Uint8Array(muxer.target.buffer); let bs = ''; for (let i = 0; i < u8.length; i += 8192) bs += String.fromCharCode(...u8.subarray(i, i + 8192)); await __potato.video.addFiles(").replace("{ type: 'video/mp4' })]); }", "{ type: 'video/mp4' })]); return btoa(bs); }")


def regress(br):
    print('D. 2차 검수: 얹는 영상 칸 이름 · 풀기가 멈춰도 내보내기 (80·25)')
    ctx = br.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True); ctx.add_init_script(HANG)
    page = ctx.new_page(); page.set_default_timeout(20000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="아니요"'); page.wait_for_function("window.__potato && __potato.store && __potato.video && __potato.enc")
    P = lambda js, a=None: page.evaluate(js, a)
    toasts = lambda: ' '.join(page.locator('.toast').all_inner_texts())
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    mp4 = P(CLIP64); page.wait_for_function(SQ + ".scenes.length === 1 && !!%s.scenes[0].clip" % SQ, timeout=30000)
    P("() => { const s = __potato.video.seqOf(); s.fps = 30; s.w = 320; s.h = 180; __potato.store.commit('준비'); }")
    path = os.path.join(D, '얹을 번호.mp4'); open(path, 'wb').write(base64.b64decode(mp4))
    # ---- 얹는 영상 칸: '앞 자르기'(영상 안에서 몇 초부터)와 '시간 · 시작'(언제 나타날지)이 다른 이름 ----
    P("__potato.video.seek(0.2)"); page.keyboard.press('Escape')
    with page.expect_file_chooser() as fc: P("__potato.run('video.addOverClip')")
    fc.value.set_files(path); page.wait_for_function("(%s.overs || []).length === 1 && !!%s.overs[0].clip" % (SQ, SQ), timeout=20000)
    page.wait_for_timeout(200)
    f = P("""(() => { const i = document.querySelector('.vid-side input[aria-label*="얹는 영상의 몇 초부터 쓸지"]'); if (!i) return null; const fl = i.closest('.field'), u = fl.querySelector('.field-unit'), nx = fl.nextElementSibling;
      return { name: fl.querySelector('.field-name').textContent, aria: i.getAttribute('aria-label'), unit: u.textContent, ur: u.getBoundingClientRect().right, uw: u.scrollWidth, ucw: u.clientWidth, nl: nx ? nx.getBoundingClientRect().left : 1e9, nt: nx ? nx.textContent : '',
        names: [...document.querySelectorAll('.vid-side .field-name')].map(n => n.textContent) }; })()""")
    ok(f and f['name'] == '앞 자르기' and f['aria'].startswith('앞 자르기'), "얹는 영상 안에서 몇 초부터 쓸지는 '앞 자르기' (읽어 주는 이름도 같은 말로 시작)", f)
    ok(f and f['names'].count('시작') == 1, "'시작'은 '시간' 묶음의 나타나는 때 하나뿐이에요", f and f['names'])
    ok(f and f['unit'] == '초' and f['ur'] <= f['nl'] + 0.5 and f['uw'] <= f['ucw'] + 1 and '짧으면 되풀이' in f['nt'], "'초'가 옆의 '짧으면 되풀이'를 덮지 않아요", f)
    ok('소리도 같이 나와요' in page.locator('.vid-side').inner_text() and '소리는 나오지 않아요' not in page.locator('.vid-side').inner_text(), '얹은 영상 소리 안내가 실제와 같아요 (같이 나와요)')
    P("() => { const s = __potato.video.seqOf(); s.overs = []; __potato.store.commit('빼기'); }")
    # ---- 풀기가 멈춘 컴퓨터: 한도가 지나면 그 클립만 예전 방법으로 (끝없이 기다리지 않아요) ----
    times = [(i + 0.5) / 30 for i in range(12)]
    P("() => { Object.assign(__potato.video.clipLimit, { open: 3000, first: 1500, next: 800 }); window.__hang = true; }")
    r = P("""async ([times]) => { const w = 320, h = 180, idx = d => { let v = 0; for (let k = 0; k < 7; k++) { const x = k * 44 + 22, y = 20; if (d.data[(y * w + x) * 4] > 128) v |= 1 << k; } return v; };
      const t0 = performance.now(); const A = await Promise.race([__potato.video.exportFrames(times, w, h, true), new Promise(r => setTimeout(() => r(null), 60000))]); return A ? { ms: performance.now() - t0, ix: A.map(idx) } : null; }""", [times])
    ok(r is not None, '풀기가 멈춰도 그리기가 끝나요 (예전에는 끝없이 기다렸어요)')
    if r:
        good = sum(1 for i, v in enumerate(r['ix']) if v == i)
        print('    멈춘 풀기 → 예전 방법: %.1f초, 맞는 장 %d/%d' % (r['ms'] / 1000, good, len(times)))
        ok(good >= len(times) * 4 // 5, '예전 방법으로 돌아가 맞는 장을 그려요', r['ix'])
    # ---- 멈추기: 한도를 길게 두어도 누르면 바로 멈춰요 ----
    P("() => { Object.assign(__potato.video.clipLimit, { open: 60000, first: 60000, next: 60000 }); document.querySelectorAll('.toast').forEach(t => t.remove()); }")
    page.click('.vid-bar >> text=내보내기'); page.wait_for_selector('.dlg >> text=영상 내보내기'); page.click('.choice-item >> text=영상 (MP4)')
    page.click('.dlg-foot >> text=내보내기'); page.wait_for_selector('.dlg >> text=파일을 만드는 중이에요'); page.wait_for_timeout(1500)
    t0 = time.time(); page.click('.dlg-foot >> text=멈추기')
    page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.innerText.includes('내보내기를 멈췄어요'))", timeout=15000)
    ok(time.time() - t0 < 5, "풀기가 멈춰 있어도 '멈추기'를 누르면 바로 멈춰요", '%.1f초' % (time.time() - t0))
    P("window.__hang = false"); page.wait_for_timeout(200)
    ok(not page.locator('.dlg >> text=파일을 만드는 중이에요').count(), '진행 창이 닫혔어요')
    ok(not page.errs, '화면 오류 없음', page.errs); ctx.close()


with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome', args=['--autoplay-policy=no-user-gesture-required'])
    t0 = time.time()
    sounds(br); clips(br); deck(br); deck(br, calm=True); regress(br)
    br.close()
    print('%.0f초' % (time.time() - t0))
if FAIL: print('틀린 것:', FAIL); sys.exit(1)
print('통과')
