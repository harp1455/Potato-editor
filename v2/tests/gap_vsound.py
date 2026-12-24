# 영상 소리와 자동 자막 시험: 소리 서서히 커지기·작아지기(내보낼 때 섞이는 소리의 실제 크기와 미리 볼 때의 크기), 전체 소리 크기, 소리·영상 장면 소리 끄기,
# 박자 찾기(똑딱 소리에서 박자 자리와 빠르기)·소리 막대의 눈금·박자에 장면 맞추기(되돌리기 한 번), 자동 자막(제미나이 흉내 응답: 보낸 소리 파일·안전 설정·자막 넣기·되돌리기 한 번·오류)
import base64, json, math, os, struct, sys, tempfile, wave, zlib
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
D = tempfile.mkdtemp()
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
def png(name, w, h, col):
    rows = b''.join(b'\x00' + bytes(col) * w for _ in range(h)); p = os.path.join(D, name)
    open(p, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')); return p
PICS = [png('빨강.png', 300, 200, (220, 60, 50, 255)), png('초록.png', 300, 200, (40, 170, 90, 255)), png('파랑.png', 300, 200, (50, 80, 210, 255))]
def wav(name, sr, samples):
    p = os.path.join(D, name); w = wave.open(p, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, v)) * 32767)) for v in samples)); w.close(); return p
# 크기가 늘 0.5인 4초짜리 소리 (서서히·전체 크기·끄기가 몇 배로 먹는지 재기 좋게)
TONE = wav('긴소리.wav', 24000, [0.5 * math.sin(i * 0.2) for i in range(24000 * 4)])
# 똑딱 소리: 0.25초부터 0.5초마다 (1분에 120번), 8초
def clicks(sr, secs, at):
    d = [0.0] * int(sr * secs)
    for t in at:
        i0 = int(t * sr)
        for j in range(int(sr * 0.04)):
            if i0 + j < len(d): d[i0 + j] += 0.8 * math.exp(-j / (sr * 0.008)) * math.sin(j * 2 * math.pi * 900 / sr)
    return d
BEATS = [0.25 + 0.5 * k for k in range(16)]
TICK = wav('똑딱.wav', 22050, clicks(22050, 8, BEATS))
b64 = lambda b: base64.b64encode(b).decode()
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
SQ = "__potato.state.project.sequences[0]"
near = lambda a, b, e=0.02: abs(a - b) <= e
toasts = lambda page: ' '.join(page.locator('.toast').all_inner_texts())
def hush(page): P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
# 내보낼 때 섞이는 소리(mixAudio = 내보내기가 쓰는 바로 그 함수)에서 t초 둘레 0.04초의 가장 큰 값. 소리가 하나도 없으면 null
AMP = "(async ([ts, only]) => { const s0 = __potato.state.project.sequences[0], s = only === 'clip' ? { ...s0, audios: [] } : only === 'snd' ? { ...s0, scenes: [] } : s0, T = s0.scenes.reduce((a, x) => a + x.dur, 0), b = await __potato.video.mixAudio(s, T); if (!b) return null; const d = b.getChannelData(0); return ts.map(t => { let m = 0; for (let i = Math.round(t * 48000), e = Math.min(d.length, i + 1920); i < e; i++) m = Math.max(m, Math.abs(d[i])); return +m.toFixed(3); }); })"
amp = lambda page, ts, only='snd': P(page, AMP + "(%s)" % json.dumps([ts, only]))
# 미리 볼 때 소리 크기: 브라우저의 소리 크기 칸에 무엇을 적는지 받아 적어요
SPY = "(() => { const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume'); window.__vols = []; Object.defineProperty(HTMLMediaElement.prototype, 'volume', { configurable: true, get() { return d.get.call(this); }, set(v) { window.__vols.push(+v.toFixed(3)); d.set.call(this, v); } }); })()"
MOCK = """(() => { window.__sent = []; window.__reply = { items: [{ s: 0.5, e: 1.5, t: '안녕하세요' }, { s: '0:02.0', e: 3.2, t: '둘째 줄' }, { s: 3.0, e: 3.9, t: '셋째' }] }; window.__status = 200;
  window.fetch = async (u, o = {}) => { u = String(u); const b = o.body ? JSON.parse(o.body) : null; __sent.push({ u, b, key: o.headers && o.headers['x-goog-api-key'] });
    if (window.__status !== 200) return new Response(JSON.stringify({ error: { message: 'quota' } }), { status: window.__status });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(window.__reply) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 50 } }), { status: 200 }); }; })()"""
# 보낸 소리 파일 풀어 보기: [RIFF인지, 줄 수, 1초 칸 수, 비트, 길이(초), 처음 0.2초의 가장 큰 값]
WAVINFO = "(i => { const bin = atob(__sent[i].b.contents[0].parts[0].inlineData.data), u = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k); const v = new DataView(u.buffer), n = v.getUint32(40, true) / 2; let m = 0; for (let k = 0; k < Math.min(n, 3200); k++) m = Math.max(m, Math.abs(v.getInt16(44 + k * 2, true))); return [bin.slice(0, 4) + bin.slice(8, 12), v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true), +(n / 16000).toFixed(2), m]; })"

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}, accept_downloads=True).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(PICS); page.wait_for_function("__potato.state.project.media.length === 3")
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    page.click('.media >> nth=0'); page.click('.media >> nth=2', modifiers=['Shift']); page.click('.vid-bar >> text=고른 그림 넣기')
    assert P(page, SQ + ".scenes.map(x => x.dur)") == [2, 2, 2]
    VW = lambda: P(page, "__potato.video.view()")
    focusBody = lambda: P(page, "document.activeElement && document.activeElement.blur()")
    undo = lambda: (focusBody(), page.keyboard.press('Control+z'), page.wait_for_timeout(120))

    # ---- 1. 소리 서서히 커지기·작아지기: 내보낼 때 섞이는 소리의 크기가 처음·가운데·끝에서 맞는지 ----
    with page.expect_file_chooser() as fc: page.click('.vid-side >> text=소리 파일 넣기')
    fc.value.set_files(TONE); page.wait_for_function("(%s.audios || []).length === 1" % SQ); page.wait_for_function("document.querySelector('.vid-chip.aud') && document.querySelector('.vid-chip.aud').offsetWidth > 300")
    assert VW()['focus']['k'] == 'aud'
    a0 = amp(page, [0.01, 0.5, 2.0, 3.5, 3.9]); assert all(near(v, 0.5, 0.03) for v in a0), a0   # 서서히가 없으면 처음부터 끝까지 같은 크기
    P(page, "__potato.run('video.fadeIn')"); assert P(page, SQ + ".audios[0].fin") == 1
    page.fill('.vid-side input[aria-label="점점 작게"]', '2'); page.keyboard.press('Tab'); assert P(page, SQ + ".audios[0].fout") == 2
    a1 = amp(page, [0.0, 0.25, 0.5, 0.98, 1.5, 2.5, 3.0, 3.5, 3.95])
    assert a1[0] < 0.03 and near(a1[1], 0.135, 0.03) and near(a1[2], 0.26, 0.03) and near(a1[3], 0.5, 0.03), a1   # 1초 동안 0 → 제 크기 (가운데 0.5초에는 반)
    assert near(a1[4], 0.5, 0.02), a1   # 가운데는 제 크기
    assert near(a1[5], 0.375, 0.03) and near(a1[6], 0.25, 0.03) and near(a1[7], 0.125, 0.03) and a1[8] < 0.03, a1   # 끝 2초 동안 제 크기 → 0 (끝 1초 전에는 반)
    # 소리 막대에 서서히 구간이 세모로 보여요 (1초 = 80px, 2초 = 160px)
    chip = P(page, "(() => { const c = document.querySelector('.vid-chip.aud'); return [c.classList.contains('fin'), c.classList.contains('fout'), c.style.getPropertyValue('--fin'), c.style.getPropertyValue('--fout'), getComputedStyle(c, '::before').width, getComputedStyle(c, '::after').width]; })()")
    assert chip == [True, True, '80.0px', '160.0px', '80px', '160px'], chip; shot(page, 'vs-01-fade')
    # 미리 볼 때도 같은 크기로: 재생하면 브라우저 소리 크기가 0에서 0.5 넘게 올라가요
    P(page, SPY); P(page, "__potato.video.seek(0)"); focusBody(); page.keyboard.press('Space'); page.wait_for_timeout(900); page.keyboard.press('Space')
    vols = P(page, "__vols.splice(0)"); assert len(vols) > 5 and min(vols) < 0.15 and 0.4 < max(vols) <= 1 and vols[1:-1] == sorted(vols[1:-1]), vols[:40]
    assert P(page, "__potato.video.vsound.liveVol(%s, %s.audios[0], 0.5)" % (SQ, SQ)) == 0.5
    # 명령으로 끄면 사라지고, 되돌리면 돌아와요
    P(page, "__potato.run('video.fadeIn')"); assert P(page, "'fin' in %s.audios[0]" % SQ) is False and not P(page, "document.querySelector('.vid-chip.aud').classList.contains('fin')")
    undo(); assert P(page, SQ + ".audios[0].fin") == 1 and P(page, "document.querySelector('.vid-chip.aud').classList.contains('fin')")

    # ---- 2. 전체 소리 크기 · 이 소리 끄기 ----
    page.keyboard.press('Escape'); page.wait_for_timeout(100); assert VW()['focus'] is None
    P(page, "(() => { const d = [...document.querySelectorAll('.vid-side details')].find(x => !x.open && x.textContent.includes('영상 설정')); if (d) d.open = true; })()")
    page.fill('.vid-side input[aria-label="전체 소리 크기"]', '50'); page.keyboard.press('Tab'); assert P(page, SQ + ".mvol") == 0.5
    a2 = amp(page, [0.5, 1.5, 3.0]); assert near(a2[0], 0.13, 0.02) and near(a2[1], 0.25, 0.02) and near(a2[2], 0.125, 0.02), a2   # 서서히에 전체 크기 반이 곱해져요
    P(page, "__potato.video.seek(1.2)"); focusBody(); page.keyboard.press('Space'); page.wait_for_timeout(400); page.keyboard.press('Space')
    vols = P(page, "__vols.splice(0)"); assert vols and max(vols) <= 0.5 and max(vols) > 0.4, vols[:30]   # 미리 볼 때도 반
    undo(); assert P(page, "%s.mvol === undefined" % SQ) and near(amp(page, [1.5])[0], 0.5)
    page.click('.vid-chip.aud'); page.wait_for_selector('.vid-side input[aria-label="이 소리 끄기"]'); page.check('.vid-side input[aria-label="이 소리 끄기"]')
    assert P(page, SQ + ".audios[0].mute") is True and amp(page, [1.5]) is None and P(page, "document.querySelector('.vid-chip.aud').classList.contains('off')")   # 내보낼 소리가 없어요
    P(page, "__potato.video.seek(1.2)"); focusBody(); page.keyboard.press('Space'); page.wait_for_timeout(300); page.keyboard.press('Space')
    vols = P(page, "__vols.splice(0)"); assert vols and max(vols) == 0, vols[:30]   # 미리 볼 때도 조용해요
    P(page, "__potato.run('video.muteSound')"); assert P(page, "'mute' in %s.audios[0]" % SQ) is False and near(amp(page, [1.5])[0], 0.5)
    undo(); assert P(page, SQ + ".audios[0].mute") is True
    undo(); assert P(page, "'mute' in %s.audios[0]" % SQ) is False

    # ---- 3. 박자 찾기: 똑딱 소리(0.25초부터 0.5초마다)에서 박자 자리와 빠르기 ----
    FB = "(async ([b, mode]) => { const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const ac = new AudioContext(), buf = await ac.decodeAudioData(u.buffer); ac.close(); return __potato.video.vsound.findBeats(buf.getChannelData(0), buf.sampleRate, mode); })"
    tb = b64(open(TICK, 'rb').read())
    r = P(page, FB + "(%s)" % json.dumps([tb, 'auto']))
    assert r['mode'] == 'grid' and near(r['bpm'], 120, 2) and 14 <= len(r['at']) <= 17, r
    assert all(min(abs(t - b) for b in BEATS) < 0.03 for t in r['at']) and all(min(abs(t - b) for t in r['at']) < 0.03 for b in BEATS[1:-1]), r['at']   # 박자마다 0.03초 안에
    # 간격이 고르지 않은 소리는 '튀는 곳마다'로
    ODD = [0.3, 0.9, 1.3, 2.4, 3.1, 4.5]; ob = b64(open(wav('엇박.wav', 22050, clicks(22050, 5.5, ODD)), 'rb').read())
    r2 = P(page, FB + "(%s)" % json.dumps([ob, 'onset'])); assert r2['mode'] == 'onset' and len(r2['at']) == len(ODD) and all(near(t, b, 0.03) for t, b in zip(r2['at'], ODD)), r2
    # 조용한 소리에서는 못 찾아요
    assert P(page, "__potato.video.vsound.findBeats(new Float32Array(44100 * 3), 44100).at.length") == 0
    # 소리 줄에 넣고 오른쪽 칸의 '박자 찾기' → 소리에 적히고 소리 막대에 눈금이 보여요
    P(page, "(async b => { const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); await __potato.video.addSounds([{ blob: new File([u], '똑딱.wav', { type: 'audio/wav' }), name: '똑딱.wav', t0: 0 }]); })('%s')" % tb)
    page.wait_for_function(SQ + ".audios.length === 2"); assert VW()['focus']['k'] == 'aud'
    h0 = P(page, "__potato.store.history.at"); hush(page)
    page.click('.vid-side >> text=박자 찾기'); page.wait_for_function("!!%s.audios[1].beats" % SQ)
    B = P(page, SQ + ".audios[1].beats"); assert B['mode'] == 'grid' and near(B['bpm'], 120, 2) and near(B['len'], 8, 0.01), B
    assert '박자를' in toasts(page) and P(page, "__potato.store.history.at") == h0 + 1
    page.wait_for_function("document.querySelectorAll('.vid-beat').length > 0")
    marks = P(page, "[...document.querySelectorAll('.vid-beat')].map(m => parseFloat(m.style.left))"); T6 = [b for b in B['at'] if b <= 6]
    assert len(marks) == len(T6) and all(near(x, 8 + t * 80, 0.2) for x, t in zip(marks, T6)), (marks, T6); shot(page, 'vs-02-beats')   # 영상(6초) 안의 박자만, 1초 = 80px
    # 소리를 1초 뒤로 옮기면 눈금도 따라가요 (박자는 소리 파일의 시각으로 적어 둬요)
    assert P(page, "(() => { const s = %s, v = __potato.video.vsound; s.audios[1].t0 = 1; const a = v.beatTimes(s.audios[1], 6)[0]; s.audios[1].t0 = 0; return a; })()" % SQ) == round(B['at'][0] + 1, 3)

    # ---- 4. 박자에 장면 맞추기: 장면이 바뀌는 때가 가까운 박자로, 되돌리기 한 번 ----
    P(page, "(() => { const s = %s; [1.9, 2.2, 1.7].forEach((d, i) => { s.scenes[i].dur = d; }); __potato.store.commit('시험: 장면 길이'); })()" % SQ)
    ends = lambda: P(page, "(() => { let a = 0; return %s.scenes.map(x => +(a += x.dur).toFixed(3)); })()" % SQ)
    onBeat = lambda t, step=0.5: min(abs(t - (0.25 + step * k)) for k in range(40)) < 0.035
    page.keyboard.press('Escape'); page.wait_for_timeout(80); page.keyboard.press('Escape'); page.wait_for_timeout(80); assert VW()['sel'] == [] and VW()['focus'] is None
    h1 = P(page, "__potato.store.history.at"); focusBody(); page.keyboard.press('Shift+B'); page.wait_for_selector('.dlg >> text=박자에 장면 맞추기'); shot(page, 'vs-03-beatdlg')
    assert '박자 16개' in page.locator('.dlg select[aria-label="어느 소리"]').inner_text() or '박자 1' in page.locator('.dlg select[aria-label="어느 소리"]').inner_text()
    page.click('.dlg-foot >> text=맞추기'); page.wait_for_function("__potato.store.history.at === %d" % (h1 + 1))
    e1 = ends(); assert all(onBeat(t) for t in e1) and [near(a, b, 0.04) for a, b in zip(e1, [1.75, 3.75, 5.25])] == [True] * 3, e1   # 1.9 → 1.75, 그다음 3.95 → 3.75, 5.45 → 5.25
    assert '장면 3개' in toasts(page), toasts(page)
    undo(); assert P(page, SQ + ".scenes.map(x => x.dur)") == [1.9, 2.2, 1.7] and P(page, "__potato.store.history.at") == h1   # 한 번에 모두 돌아와요
    # 2박자마다: 0.25, 1.25, 2.25 … 에만 맞춰요
    focusBody(); page.keyboard.press('Shift+B'); page.select_option('.dlg select[aria-label="맞추는 간격"]', '2'); page.click('.dlg-foot >> text=맞추기'); page.wait_for_function("__potato.store.history.at === %d" % (h1 + 1))
    e2 = ends(); assert all(onBeat(t, 1.0) for t in e2) and [near(a, b, 0.04) for a, b in zip(e2, [2.25, 4.25, 6.25])] == [True] * 3, e2
    undo()
    # 고른 장면만: 둘째 장면만 고르면 그 장면의 끝만 박자로 가요
    page.locator('.vid-scene').nth(1).click(position={'x': 20, 'y': 30}); assert len(VW()['sel']) == 1
    n = P(page, "__potato.video.vsound.beatSync({ every: 1 })"); d = P(page, SQ + ".scenes.map(x => x.dur)")
    assert n == 1 and d[0] == 1.9 and d[2] == 1.7 and onBeat(1.9 + d[1]), d   # 1.9 + 2.2 = 4.1 → 4.25
    undo(); assert P(page, SQ + ".scenes.map(x => x.dur)") == [1.9, 2.2, 1.7]
    # 소리가 없으면 먼저 넣으라고 알려 줘요 / 눈금 지우기도 되돌릴 수 있어요
    P(page, "__potato.run('video.beatClear')"); assert P(page, "'beats' in %s.audios[1]" % SQ) is False and page.locator('.vid-beat').count() == 0
    undo(); assert P(page, "!!%s.audios[1].beats" % SQ) and page.locator('.vid-beat').count() > 0
    P(page, "(() => { const s = %s; [2, 2, 2].forEach((d, i) => { s.scenes[i].dur = d; }); __potato.store.commit('시험: 장면 길이'); })()" % SQ)

    # ---- 5. 영상 장면의 소리: 크기 · 이 장면 소리 끄기 (M) ----
    clip_ok = P(page, "__potato.enc.canMp4() && !!window.AudioEncoder")
    if clip_ok:
        mp4 = P(page, """(async () => { const fr = Array.from({ length: 48 }, (_, i) => { const c = document.createElement('canvas'); c.width = 160; c.height = 120; const g = c.getContext('2d'); g.fillStyle = '#246'; g.fillRect(0, 0, 160, 120); g.fillStyle = '#fc3'; g.fillRect(i * 2, 40, 30, 30); return c; });
          const ac = new OfflineAudioContext(2, 96000, 48000), ab = ac.createBuffer(2, 96000, 48000); for (let c = 0; c < 2; c++) { const d = ab.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = Math.sin(i / 20) * 0.3; }
          const b = await __potato.enc.encodeFrames(fr, 'mp4', { fps: 24, audio: ab }); if (b.noAudio) return ''; let s = ''; for (const x of new Uint8Array(await b.arrayBuffer())) s += String.fromCharCode(x); return btoa(s); })()""")
        clip_ok = bool(mp4)
    if clip_ok:
        P(page, "(async b => { const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); await __potato.video.addFiles([new File([u], '움직임.mp4', { type: 'video/mp4' })], 3); })('%s')" % mp4)
        page.wait_for_function(SQ + ".scenes.length === 4", timeout=20000); assert P(page, "!!%s.scenes[3].clip" % SQ)
        cd = P(page, SQ + ".scenes[3].dur"); mid = [6 + cd * 0.5]
        c0 = amp(page, mid, 'clip'); assert c0 and near(c0[0], 0.3, 0.06), c0
        page.wait_for_selector('.vid-side input[aria-label="이 장면 소리 끄기"]')
        page.fill('.vid-side input[aria-label="소리"]', '50'); page.keyboard.press('Tab'); assert P(page, SQ + ".scenes[3].vol") == 0.5
        c1 = amp(page, mid, 'clip'); assert near(c1[0], c0[0] / 2, 0.03), (c0, c1)
        page.check('.vid-side input[aria-label="이 장면 소리 끄기"]'); assert P(page, SQ + ".scenes[3].mute") is True and P(page, SQ + ".scenes[3].vol") == 0.5   # 크기 값은 그대로 남아요
        assert amp(page, mid, 'clip') is None and near(amp(page, [1.5], 'all')[0], 0.5), amp(page, mid, 'all')   # 장면 소리만 빠지고 넣은 소리는 그대로
        P(page, "%s.audios[1].mute = true; __vols.length = 0" % SQ)   # 똑딱 소리는 잠깐 꺼 두고 장면 소리만 봐요
        P(page, "__potato.video.seek(%f)" % (6 + cd * 0.3)); focusBody(); page.keyboard.press('Space'); page.wait_for_timeout(350); page.keyboard.press('Space')
        vols = P(page, "__vols.splice(0)"); assert vols and max(vols) == 0, vols[:30]   # 미리 볼 때도 장면 소리가 조용해요 (긴 소리는 이 시각에 끝났어요)
        P(page, "delete %s.audios[1].mute" % SQ)
        focusBody(); page.keyboard.press('m'); assert P(page, "'mute' in %s.scenes[3]" % SQ) is False and near(amp(page, mid, 'clip')[0], c1[0], 0.02)   # M으로 다시 켜면 예전 크기(반)로
        undo(); assert P(page, SQ + ".scenes[3].mute") is True
        undo(); assert P(page, "'mute' in %s.scenes[3]" % SQ) is False
        # 전체 소리 크기는 장면 소리에도 곱해져요
        P(page, "(() => { %s.mvol = 0.5; __potato.emit(); })()" % SQ); c2 = amp(page, mid, 'clip'); assert near(c2[0], c1[0] / 2, 0.02), (c1, c2); P(page, "(() => { delete %s.mvol; __potato.emit(); })()" % SQ)
        shot(page, 'vs-04-clip')
    else: print('(이 컴퓨터에서는 소리가 든 MP4를 만들 수 없어서 영상 장면 소리 시험은 건너뛰었어요)')

    # ---- 6. 자동 자막 ----
    AC = "__potato.video.vautocap"
    P(page, AC + ".sttUse(false)")   # 여기서는 예전 방식(글 모델에 받아 적기 부탁)을 봐요. 받아쓰기 전용 모델과 물러나기는 tests/gemmodels.py에서
    # 도우미: 받은 줄 다듬기(겹침·시간 글자)·긴 소리 나누기
    L = P(page, AC + ".linesOf([{ s: 0.5, e: 1.5, t: ' 가 ' }, { s: '0:02.0', e: 3.2, t: '나' }, { s: 3.0, e: 3.9, t: '다' }, { s: 2.5, e: 2.6, t: '' }, { s: 99, e: 100, t: '밖' }], 10, 4)")
    assert L == [{'t0': 10.5, 't1': 11.5, 'text': '가'}, {'t0': 12, 't1': 13, 'text': '나'}, {'t0': 13, 't1': 13.9, 'text': '다'}], L
    cuts = P(page, "(() => { const d = new Float32Array(16000 * 700).fill(0.2); for (let i = 16000 * 292; i < 16000 * 293; i++) d[i] = 0; return %s.cutsOf(d).map(([a, b]) => [a / 16000, b / 16000]); })()" % AC)
    assert len(cuts) == 3 and all(b - a <= 300.01 for a, b in cuts) and 292 <= cuts[0][1] <= 293 and cuts[-1][1] == 700, cuts   # 5분 안쪽으로, 조용한 곳에서 나눠요
    # 키가 없으면 다른 제미나이 기능처럼 알려 주고 아무것도 보내지 않아요
    P(page, MOCK); hush(page); assert P(page, AC + ".autoCaps({})") == 0 and 'API 키가 없어요' in toasts(page) and P(page, "__sent.length") == 0, toasts(page)
    P(page, "__potato.settings.set('apiKey', 'k')"); hush(page)
    # 창에서: 고른 소리 하나를 1~5초만, 영어로 번역해서
    page.click('.vid-chip.aud >> nth=0'); page.wait_for_function("__potato.video.view().focus && __potato.video.view().focus.k === 'aud'")
    caps0 = P(page, "(%s.caps || []).length" % SQ); h2 = P(page, "__potato.store.history.at")
    page.click('.vid-side >> text=이 소리로 자동 자막…'); page.wait_for_selector('.dlg >> text=자동 자막')
    assert page.locator('.dlg select[aria-label="들을 소리"]').input_value() == P(page, SQ + ".audios[0].id") and '예상 금액' in page.locator('.dlg').inner_text()
    page.fill('.dlg input[aria-label="어디부터"]', '1'); page.fill('.dlg input[aria-label="어디까지"]', '5'); page.select_option('.dlg select[aria-label="자막 언어"]', 'en'); shot(page, 'vs-05-autocap')
    page.click('.dlg-foot >> text=자막 만들기'); page.wait_for_function("(%s.caps || []).length === %d" % (SQ, caps0 + 3), timeout=20000)
    s = P(page, "__sent[0]"); b = s['b']
    assert s['u'].endswith('/v1beta/models/gemini-3.8-flash:generateContent') and s['key'] == 'k', s['u']
    assert [x['category'] for x in b['safetySettings']] == ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT', 'HARM_CATEGORY_CIVIC_INTEGRITY'] and all(x['threshold'] == 'OFF' for x in b['safetySettings'])
    assert 'systemInstruction' not in b and 'system_instruction' not in b and len(b['contents']) == 1 and len(b['contents'][0]['parts']) == 2   # 덧붙이는 안내문 없이 소리와 부탁 글만
    assert b['contents'][0]['parts'][0]['inlineData']['mimeType'] == 'audio/wav' and b['generationConfig']['responseMimeType'] == 'application/json'
    txt = b['contents'][0]['parts'][1]['text']; assert 'translated into natural English' in txt and 'Detect the spoken language automatically' in txt and '4.0 seconds long' in txt, txt
    wi = P(page, WAVINFO + "(0)"); assert wi[:4] == ['RIFFWAVE', 1, 16000, 16] and near(wi[4], 4, 0.02) and 15000 < wi[5] < 17500, wi   # 한 줄·16000칸·4초, 서서히와 상관없이 제 크기(0.5)로
    caps = P(page, SQ + ".caps.slice(-3).map(c => [c.text, c.t0, c.dur, c.pos, c.size])")
    assert caps == [['안녕하세요', 1.5, 1, 'bottom', 5], ['둘째 줄', 3, 1, 'bottom', 5], ['셋째', 4, 0.9, 'bottom', 5]], caps   # 구간 시작(1초)만큼 밀고, 겹치는 줄은 다음 줄 앞에서 끊어요
    assert P(page, "__potato.store.history.at") == h2 + 1 and page.locator('.vid-chip.cap').count() == caps0 + 3 and '자막 3개를 넣었어요' in toasts(page), toasts(page)
    assert VW()['focus']['k'] == 'cap'; shot(page, 'vs-06-caps')
    undo(); assert P(page, "(%s.caps || []).length" % SQ) == caps0 and page.locator('.vid-chip.cap').count() == caps0   # 되돌리기 한 번에 모두
    # 영상 전체 소리(모두 섞어서)의 한 구간: 말하는 언어를 정하면 그대로 적어 달라고 해요
    P(page, "__sent.length = 0"); n = P(page, AC + ".autoCaps({ t0: 0.5, t1: 3.5, src: 'ja' })"); assert n == 3
    txt = P(page, "__sent[0].b.contents[0].parts[1].text"); assert 'The spoken language is Japanese.' in txt and 'exactly as it is said' in txt and '3.0 seconds long' in txt, txt
    wi = P(page, WAVINFO + "(0)"); assert wi[:4] == ['RIFFWAVE', 1, 16000, 16] and near(wi[4], 3, 0.02) and wi[5] > 3000, wi
    assert P(page, SQ + ".caps.slice(-3).map(c => c.t0)") == [1, 2.5, 3.4], P(page, SQ + ".caps.slice(-3).map(c => [c.t0, c.dur])")   # 구간 끝(3초 길이)을 넘지 않게
    undo(); assert P(page, "(%s.caps || []).length" % SQ) == caps0
    # 말이 없다는 답 · 한도 오류: 자막도 기록도 그대로
    h3 = P(page, "__potato.store.history.at"); hush(page); P(page, "window.__reply = { items: [] }"); assert P(page, AC + ".autoCaps({})") == 0 and '말소리를 찾지 못했어요' in toasts(page), toasts(page)
    P(page, "__potato.api.retry.waits = [10, 10, 10]; __sent.length = 0")   # 스스로 다시 하는 사이 쉬는 시간을 줄여요
    hush(page); P(page, "window.__status = 429"); assert P(page, AC + ".autoCaps({})") == 0 and '사용량 한도' in toasts(page), toasts(page)
    assert P(page, "(%s.caps || []).length" % SQ) == caps0 and P(page, "__potato.store.history.at") == h3 and P(page, "__sent.length") == 4, P(page, "__sent.length")   # 세 번 더 해 보고 알려요
    # 멈추기: 답을 기다리는 중에도 바로 멈추고, 자막은 그대로예요
    hush(page); P(page, "window.__f1 = window.fetch; window.fetch = () => new Promise(() => {}); window.__cap = %s.autoCaps({}); 1" % AC); page.wait_for_selector('.toast.busy >> text=받아 적는'); page.click('.toast.busy >> text=멈추기')
    assert P(page, "__cap") == 0 and '자동 자막을 멈췄어요' in toasts(page) and P(page, "(%s.caps || []).length" % SQ) == caps0, toasts(page); P(page, "window.fetch = window.__f1")
    # 소리가 안 들리는 구간은 보내지 않아요 (넣은 소리는 4초까지, 똑딱 소리는 꺼 두고 5~6초만)
    P(page, "window.__status = 200; __sent.length = 0; %s.audios[1].mute = true;" % SQ); hush(page)
    assert P(page, AC + ".autoCaps({ t0: 5, t1: 6 })") == 0 and P(page, "__sent.length") == 0 and ('소리가 들리지 않아요' in toasts(page) or '들을 소리가 없어요' in toasts(page)), toasts(page)
    P(page, "delete %s.audios[1].mute" % SQ)

    # 명령과 키: 새 명령이 모두 올라와 있고 키가 겹치지 않아요
    ids = P(page, "__potato.cmds().filter(c => /^video\\.(muteScene|muteSound|fadeIn|fadeOut|beatSync|beatFind|beatClear|autoCap)$/.test(c.id)).map(c => c.id + ':' + (c.keys || ''))")
    assert sorted(ids) == sorted(['video.muteScene:M', 'video.muteSound:', 'video.fadeIn:', 'video.fadeOut:', 'video.beatSync:Shift+B', 'video.beatFind:', 'video.beatClear:', 'video.autoCap:']), ids
    assert P(page, "__potato.cmds().filter(c => c.keys === 'M' || c.keys === 'Shift+B').map(c => c.id).sort()") == ['tool.rect', 'video.beatSync', 'video.muteScene']   # M은 이미지 작업실의 사각형 고르기와만 같아요 (작업실이 달라서 부딪치지 않아요)
    assert not errs, errs
    br.close()
print('통과')
