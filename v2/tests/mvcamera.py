# 포테 HTML판: 새 작업 → 그림/글자 얹기 → 카메라와 색감 → 분할/복구 → 실제 다운로드
# npm run build 이후 python3 -I tests/mvcamera.py [결과 폴더]
import os, struct, sys, tempfile, zlib
from pathlib import Path
from playwright.sync_api import sync_playwright

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()).resolve()
OUT.mkdir(parents=True, exist_ok=True)
PAGE = Path(__file__).resolve().parents[2] / 'dist' / '포테스튜디오.html'
SQ = '__potato.state.project.sequences[0]'
SC = SQ + '.scenes[0]'

def png(name, w, h, rgba):
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    rows = b''.join(b'\x00' + b''.join(bytes(rgba(x,y)) for x in range(w)) for y in range(h))
    p = OUT / name
    p.write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB',w,h,8,6,0,0,0))
                  + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))
    return str(p)

# 배경의 청록색 선과 전경의 빨간 원은 각각의 위치를 검증하기 위한 표식이다.
pics = [png('01.png', 480,270, lambda x,y: (20,240,230,255) if 140 < x < 146 else
            (48,43,82,255) if x % 36 < 2 or y % 36 < 2 else (30,20,60,255)),
        png('02.png', 140,140, lambda x,y: (235,50,60,255) if (x-70)**2+(y-70)**2 < 42**2 else (0,0,0,0))]

# 실제 미리보기(선택선 제외)와 내보내기용 renderSeq의 색 표식 위치 비교
READ = """preview => {
  const c = preview ? document.querySelector('canvas.vid-view') : document.createElement('canvas');
  if (!preview) { c.width = 480; c.height = 270; }
  const g = c.getContext('2d');
  if (!preview) __potato.video.renderSeq(g, __potato.state.project.sequences[0], __potato.video.view().t, c.width, c.height);
  const row = g.getImageData(0, Math.floor(c.height / 2), c.width, 1).data;
  const red=[], blue=[];
  for(let x=0; x<c.width; x++){
    const [r,g,b] = row.slice(x*4,x*4+3);
    if(r>200 && g<90 && b<90) red.push(x);
    if(r<50 && g>210 && b>210) blue.push(x);
  }
  return [red, blue].map(a=>a.length ? (a[0]+a[a.length-1]+1)/(2*c.width) : null);
}"""

with sync_playwright() as pw:
    path = os.getenv('POTE_BROWSER')
    browser = pw.chromium.launch(**({'executable_path': path} if path else {'channel': 'chrome'}))
    page = browser.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True).new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(10000)
    P = page.evaluate
    seek = lambda t: P('__potato.video.seek(%s)' % t)
    wait = lambda: page.wait_for_function('!__potato.video.view().playing')
    sel = lambda label, v: page.locator('.vid-side select[aria-label="%s"]' % label).select_option(v)
    scene = lambda: page.locator('.vid-scene').first.click()
    def positions(t):
        seek(t)
        for_preview, for_export = P(READ, True), P(READ, False)
        assert all(v is not None for v in for_preview + for_export), (t,for_preview,for_export)
        assert all(abs(a-b)<.004 for a,b in zip(for_preview, for_export)), (t,for_preview,for_export)
        return for_export

    try:
        page.goto(PAGE.as_uri()); page.click('text="아니요"')
        with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
        fc.value.set_files(pics); page.wait_for_function('__potato.state.project.media.length === 2')
        page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
        page.click('.media >> text="01.png"'); page.click('.vid-bar >> text=고른 그림 넣기')
        scene(); page.click('.vid-side summary:has-text("MV 공간 카메라")')
        sel('카메라 경로', 'truck'); wait(); seek(0)
        assert len(P(SC + '.mvCam')) == 2
        page.click('.media >> text="02.png"'); page.click('.vid-side >> text="고른 그림 얹기"')
        sel('카메라 깊이', '70')
        assert P(SQ + '.overs[0].mvPlane') == 70
        page.wait_for_function('__potato.state.bitmaps.has(' + SQ + '.overs[0].mediaId)')
        start, end = positions(.02), positions(1.95)
        assert start[0] - end[0] > 2 * (start[1] - end[1]) > .15, (start,end)
        print('preview/renderSeq', start, end)
        # 투영된 그림을 끌면 클릭 위치와 선택선이 일치한다.
        g = P('__potato.video.view().box')
        page.mouse.move(g['x'], g['y']); page.mouse.down()
        page.mouse.move(g['x']+31,g['y']-24,steps=6); page.mouse.up()
        q = P('__potato.video.view().box')
        assert abs(q['x']-g['x']-31) < 2 and abs(q['y']-g['y']+24)<2, (g,q)
        page.keyboard.press('Control+z')
        scene(); assert positions(.02) == start
        # 직접 조작: 중간에 새 카메라 점 만들기, 휠로 Z 바꾸기
        seek(1)
        toggle = page.get_by_label('미리 보기에서 카메라 조작', exact=True)
        toggle.check()
        b = page.locator('.vid-view').bounding_box()
        x, y = b['x'] + b['width']/2, b['y'] + b['height']/2
        page.mouse.move(x,y); page.mouse.down(); page.mouse.move(x+18,y,steps=5); page.mouse.up()
        assert len(P(SC + '.mvCam')) == 3 and P(SC + '.mvCam[1].x') < 0
        page.mouse.wheel(0,-100); page.wait_for_function(SC+'.mvCam[1].z > 19')
        page.wait_for_function("document.querySelectorAll('.vid-side input[aria-label=\"카메라 전진 Z\"]')[1].value > 19")
        toggle.uncheck()
        # 색감 세 가지는 서로 다르고, 해제하면 원래 그림이 돌아온다.
        hashes = []
        for look in ['', 'mono', 'duo', 'plum', '']:
            sel('장면 색감',look)
            hashes.append(P("document.querySelector('.vid-view').toDataURL()"))
        assert len(set(hashes)) == 4 and hashes[0] == hashes[-1]
        page.screenshot(path=OUT / 'camera.png')
        # 글자 고정 기본값, 전경으로 전환 후 가로 이동, 다시 고정
        seek(0); page.click('.vid-side >> text="글자 얹기"')
        page.fill('.vid-side textarea[aria-label="얹는 글자"]','POTE  /  MV')
        page.keyboard.press('Tab')
        def text_x(t):
            seek(t); return P('__potato.video.view().box.x')
        assert text_x(.8) == text_x(1.88)
        sel('카메라 깊이','70'); assert abs(text_x(.8)-text_x(1.88)) > 20
        sel('카메라 깊이','0')
        scene(); seek(.8)
        before = [positions(t) for t in (.32, .74, 1.65)]
        seek(.8); page.locator('.vid-scene').first.focus(); page.keyboard.press('Control+b')
        assert len(P(SQ + '.scenes')) == 2
        assert [positions(t) for t in (.32, .74, 1.65)] == before
        page.keyboard.press('Control+z'); assert len(P(SQ + '.scenes')) == 1
        expected = P(SC + '.mvCam')
        page.wait_for_function('__potato.state.saved'); page.reload()
        page.wait_for_function('window.__potato && __potato.video && ' + SQ)
        assert P(SC + '.mvCam') == expected and P(SQ + '.overs[0].mvPlane') == 70
        page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
        for label, ext in [('움짤 (WebP)','webp'),('영상 (MP4)','mp4')]:
            if ext == 'mp4' and not P('__potato.enc.canMp4()'): print('SKIP MP4'); continue
            page.click('.vid-bar >> text=내보내기'); page.click('.choice-item >> text=' + label)
            with page.expect_download(timeout=60000) as dl: page.click('.dlg-foot >> text=내보내기')
            out = OUT / ('mv.' + ext); dl.value.save_as(out)
            data = out.read_bytes()
            assert b'ANMF' in data if ext == 'webp' else data[4:8] == b'ftyp'
            print(ext, len(data))
        assert not errors, errors
    except Exception:
        page.screenshot(path=OUT / 'error.png'); print(errors); raise
    finally:
        browser.close()
print('통과')
