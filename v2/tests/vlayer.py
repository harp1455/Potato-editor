# 영상 작업실 레이어·보관함 영상·소리 시험 (beta.14)
# 1. 보관함에 영상(MP4)·소리(WAV) 파일 넣기: '그림 넣기' 단추로 골라도, 보관함에 끌어 놓아도 들어가고 '영상 n초'·'소리 n초' 표시가 붙어요.
#    이미지·컷 작업실에서는 놓지 않고 알려 줘요. 영상 작업실에서 두 번 누르면 영상은 클립 장면, 소리는 재생 막대 자리의 소리 줄로 들어가요(보관함 파일은 그대로)
# 2. 클립 소리: 빠르기를 바꿔도 소리를 끄지 않고 따라가요(미리보기 빠르기·내보낼 때 섞인 소리 높이), 위 레이어에 얹은 영상의 소리도 나와요(스피커로 끄기)
# 3. 레이어 줄: 레이어마다 한 줄과 이름표, 눈(숨기면 화면·내보내기에서 빠짐), 자물쇠(잠그면 끌어도 안 움직임), 이름표 끌기·Ctrl+]로 앞뒤 순서, 되돌리기
# 4. 시간 막대 높이 손잡이
import math, os, struct, sys, tempfile, wave
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
D = tempfile.mkdtemp()
P = lambda page, js: page.evaluate(js)
SQ = "__potato.state.project.sequences[0]"
WAV = os.path.join(D, '삐.wav'); _w = wave.open(WAV, 'wb'); _w.setnchannels(1); _w.setsampwidth(2); _w.setframerate(8000); _w.writeframes(b''.join(struct.pack('<h', int(8000 * math.sin(i / 8))) for i in range(16000))); _w.close()
toasts = lambda page: ' '.join(page.locator('.toast').all_inner_texts())
def hush(page): P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
# 2초짜리 MP4(소리: 440Hz)를 편집기 안에서 만들어요
MAKE_MP4 = """(async () => { const fr = Array.from({ length: 48 }, (_, i) => { const c = document.createElement('canvas'); c.width = 160; c.height = 120; const g = c.getContext('2d'); g.fillStyle = `rgb(${i * 5},80,160)`; g.fillRect(0, 0, 160, 120); return c; });
  const ac = new OfflineAudioContext(2, 96000, 48000), ab = ac.createBuffer(2, 96000, 48000); for (let c = 0; c < 2; c++) { const d = ab.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = Math.sin(2 * Math.PI * 440 * i / 48000) * 0.3; }
  const b = await __potato.enc.encodeFrames(fr, 'mp4', { fps: 24, audio: ab }); window.__mp4 = b; let s = ''; for (const x of new Uint8Array(await b.arrayBuffer())) s += String.fromCharCode(x); return btoa(s); })()"""
# 섞인 소리(앞 1초)의 높이: 0을 지나는 횟수 ÷ 2 = 1초에 몇 번 떨리는지
PITCH = "(async () => { const b = await __potato.video.mixAudio(%s, %f); if (!b) return 0; const d = b.getChannelData(0); let z = 0; for (let i = 1 + %d; i < %d; i++) if ((d[i - 1] < 0) !== (d[i] < 0)) z++; return z / 2 / (%f); })()"

with sync_playwright() as pw:
    br = pw.chromium.launch(**({'executable_path': os.environ['POTE_BROWSER']} if os.getenv('POTE_BROWSER') else {'channel': 'chrome'}), args=['--autoplay-policy=no-user-gesture-required']); errs = []
    page = br.new_context(viewport={'width': 1440, 'height': 900}).new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="아니요"')
    mp4 = P(page, MAKE_MP4); MP4 = os.path.join(D, '춤.mp4'); open(MP4, 'wb').write(__import__('base64').b64decode(mp4))

    # 1. 보관함에 영상·소리 넣기 (그림 넣기 단추 = 파일 고르기)
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files([MP4, WAV]); page.wait_for_function("__potato.state.project.media.length === 2", timeout=20000)
    M = P(page, "__potato.state.project.media.map(m => [m.name, m.type, Math.round(m.dur * 10) / 10, m.w])")
    assert sorted(M) == [['삐.wav', 'audio', 2, 0], ['춤.mp4', 'video', 2, 160]], M
    tags = page.locator('.media .media-tag.av').all_inner_texts(); assert sorted(tags) == ['소리 2.0초', '영상 2.0초'], tags
    assert P(page, "!!__potato.state.thumbs.get(__potato.state.project.media[0].id)")
    # 이미지 작업실에서 두 번 누르면 놓지 않고 알려 줘요
    hush(page); page.dblclick('.media >> text="춤.mp4"'); page.wait_for_timeout(300)
    assert '영상 작업실에서만' in toasts(page) and P(page, "__potato.state.project.canvases.length") == 0, toasts(page)
    # 영상 작업실: 두 번 누르면 영상은 클립 장면, 소리는 재생 막대 자리 소리 줄
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    page.dblclick('.media >> text="춤.mp4"'); page.wait_for_function(SQ + " && %s.scenes.length === 1 && !!%s.scenes[0].clip" % (SQ, SQ), timeout=20000)
    P(page, "__potato.video.seek(0.5)"); page.dblclick('.media >> text="삐.wav"'); page.wait_for_function("(%s.audios || []).length === 1" % SQ)
    assert P(page, SQ + ".audios[0].t0") == 0.5 and P(page, "__potato.state.project.media.length") == 2   # 보관함 파일은 그대로
    assert page.locator('.vid-alane .vid-chip.aud').count() == 1 and page.locator('.vid-hdr .vid-hrow[data-k="aud"]').count() == 1
    page.keyboard.press('Control+z'); page.wait_for_function("!(%s.audios || []).length" % SQ)

    # 2. 빠르기 2배: 소리를 끄지 않고, 섞인 소리도 두 배 높이 (440 → 880)
    hz = P(page, PITCH % (SQ, 1.0, 0, 48000, 1.0)); assert abs(hz - 440) < 15, hz
    P(page, "__potato.run('video.selectAll'); __potato.video.speedScenes(2)")
    x = P(page, SQ + ".scenes[0]"); assert abs(x['dur'] - x['cd'] / 2) < 0.01 and x.get('vol', 1) == 1 and x['ramp']['a'] == 2, {k: v for k, v in x.items() if k != 'thumb'}
    hz = P(page, PITCH % (SQ, 1.0, 0, 40000, 40000 / 48000)); assert abs(hz - 880) < 25, hz
    # 미리보기: 클립 소리가 두 배 빠르기로 틀어져요
    P(page, "(() => { window.__aud = []; const p0 = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (this.tagName === 'AUDIO' && !__aud.includes(this)) __aud.push(this); return p0.call(this); }; })()")
    P(page, "__potato.video.seek(0); __potato.run('video.play')"); page.wait_for_function("__aud.some(a => !a.paused)", timeout=8000); page.wait_for_timeout(250)
    assert P(page, "__aud.find(a => !a.paused).playbackRate") == 2; P(page, "__potato.run('video.play')")
    page.keyboard.press('Control+z'); page.wait_for_function("!%s.scenes[0].ramp" % SQ)

    # 위 레이어에 얹은 영상: 소리가 섞이고, 이름표 스피커로 끄면 빠져요
    P(page, "__potato.video.seek(0)"); P(page, "(async () => { await __potato.video.vpic.addOverClip(new File([__mp4], '얹은 춤.mp4', { type: 'video/mp4' })); })()")
    page.wait_for_function("(%s.overs || []).some(o => o.clip)" % SQ, timeout=20000)
    P(page, SQ + ".scenes[0].mute = true")   # 장면 소리를 빼고 얹은 영상 소리만 들어 봐요
    hz = P(page, PITCH % (SQ, 1.0, 0, 40000, 40000 / 48000)); assert abs(hz - 440) < 15, ('얹은 영상 소리', hz)
    row = page.locator('.vid-hdr .vid-hrow[data-k="over"]').first; row.locator('[aria-label="소리 끄기"]').click()
    assert P(page, SQ + ".overs[0].mute") is True; assert P(page, PITCH % (SQ, 1.0, 0, 40000, 1.0)) == 0
    page.keyboard.press('Control+z'); page.wait_for_function("!%s.overs[0].mute" % SQ)
    P(page, "delete %s.scenes[0].mute" % SQ)

    # 3. 레이어 줄: 글자 두 개 얹기 → 얹은 것 세 줄 (위 줄 = 맨 나중 = 화면 앞)
    P(page, "__potato.video.seek(0.2); __potato.run('video.addText')"); P(page, "__potato.video.seek(0.3); __potato.run('video.addText')")
    page.wait_for_function("%s.overs.length === 3" % SQ)
    ids = P(page, SQ + ".overs.map(o => o.id)")
    rows = P(page, "[...document.querySelectorAll('.vid-hdr .vid-hrow[data-k=\"over\"]')].map(r => r.dataset.id)"); assert rows == ids[::-1], (rows, ids)
    chips = P(page, "[...document.querySelectorAll('.vid-lane .vid-chip.over')].map(c => [c.dataset.id, parseFloat(c.style.top)])"); tops = dict(chips)
    assert tops[ids[2]] < tops[ids[1]] < tops[ids[0]], chips   # 줄마다 따로
    # 눈: 숨기면 그 레이어만 화면에서 빠지고, 되돌리면 돌아와요
    page.locator('.vid-hrow[data-id="%s"] [aria-label^="숨기기"]' % ids[0]).click()
    assert P(page, SQ + ".overs[0].hide") is True and page.locator('.vid-chip[data-id="%s"].hid' % ids[0]).count() == 1
    page.keyboard.press('Control+z'); page.wait_for_function("!%s.overs[0].hide" % SQ)
    # 자물쇠: 잠그면 막대를 끌어도 시각이 그대로
    page.locator('.vid-hrow[data-id="%s"] [aria-label^="잠그기"]' % ids[2]).click(); assert P(page, SQ + ".overs[2].lock") is True
    t0 = P(page, SQ + ".overs[2].t0"); b = page.locator('.vid-chip[data-id="%s"]' % ids[2]).bounding_box()
    page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2); page.mouse.down(); page.mouse.move(b['x'] + b['width'] / 2 + 80, b['y'] + b['height'] / 2, steps=5); page.mouse.up()
    assert P(page, SQ + ".overs[2].t0") == t0
    page.locator('.vid-hrow[data-id="%s"] [aria-label="잠금 풀기"]' % ids[2]).click(); assert not P(page, SQ + ".overs[2].lock")
    # 이름표 끌기: 맨 아래(맨 뒤) 줄을 맨 위로 끌면 맨 앞이 돼요
    src = page.locator('.vid-hrow[data-id="%s"]' % ids[0]).bounding_box(); dst = page.locator('.vid-hrow[data-id="%s"]' % ids[2]).bounding_box()
    page.mouse.move(src['x'] + 20, src['y'] + 12); page.mouse.down(); page.mouse.move(dst['x'] + 20, dst['y'] + 4, steps=8); page.mouse.up()
    page.wait_for_function("%s.overs.at(-1).id === '%s'" % (SQ, ids[0])); assert P(page, SQ + ".overs.map(o => o.id)") == [ids[1], ids[2], ids[0]]
    page.keyboard.press('Control+z'); page.wait_for_function("%s.overs[0].id === '%s'" % (SQ, ids[0]))
    # Ctrl+] 한 칸 앞으로, Ctrl+Shift+[ 맨 뒤로 (고른 것: 맨 앞 글자)
    P(page, "__potato.video.focusItem('over', '%s', false)" % ids[1])
    P(page, "document.activeElement && document.activeElement.blur()"); page.keyboard.press('Control+]')
    assert P(page, SQ + ".overs.map(o => o.id)") == [ids[0], ids[2], ids[1]]
    page.keyboard.press('Control+Shift+BracketLeft'); assert P(page, SQ + ".overs.map(o => o.id)") == [ids[1], ids[0], ids[2]]
    # 숨긴 자막은 화면에서 빠져요 (자막 줄 첫 이름표의 눈)
    P(page, "__potato.video.seek(0.4); __potato.run('video.addCap')"); page.wait_for_function("(%s.caps || []).length === 1" % SQ)
    page.locator('.vid-hrow.group[data-k="cap"] [aria-label$="숨기기 (내보낼 때도 빠져요)"]').click(); assert P(page, SQ + ".capOff") is True
    page.keyboard.press('Control+z'); page.wait_for_function("!%s.capOff" % SQ)

    # 4. 시간 막대 높이: 손잡이를 위로 끌면 커지고 기억해요
    h0 = page.locator('.vid-tl').bounding_box()['height']; s = page.locator('.vid-split').bounding_box()
    page.mouse.move(s['x'] + s['width'] / 2, s['y'] + 3); page.mouse.down(); page.mouse.move(s['x'] + s['width'] / 2, s['y'] - 80, steps=5); page.mouse.up()
    h1 = page.locator('.vid-tl').bounding_box()['height']; assert abs(h1 - h0 - 80) < 6, (h0, h1)
    assert not errs, errs
    br.close()
print('통과: 보관함 영상·소리, 클립 소리(빠르기·얹은 영상), 레이어 줄(숨기기·잠그기·순서), 시간 막대 높이')
