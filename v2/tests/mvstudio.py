# mvstudio: 실제 HTML 속성에서 부분 적용과 재사용, 기존 프로젝트 호환과 출력.
import os, json, sys, tempfile, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

OUT = Path(sys.argv[1] if len(sys.argv)>1 else tempfile.mkdtemp()).resolve()
OUT.mkdir(parents=True,exist_ok=True)
PAGE = Path(__file__).resolve().parents[2] / 'dist' / '포테스튜디오.html'
SEQ='__potato.state.project.sequences[0]'
SC=SEQ+'.scenes[0]'
L=SEQ+'.overs[0]'
R="""() => {
 const s=__potato.video.seqOf(), c=document.createElement('canvas');c.width=300;c.height=170;
 const g=c.getContext('2d');__potato.video.renderSeq(g,s,1.25,c.width,c.height);
 return [...g.getImageData(0,0,c.width,c.height).data].reduce((a,x)=>(a*31+x)>>>0,0);
}"""
with sync_playwright() as pw:
    browser = pw.chromium.launch(**({'executable_path':os.environ['POTE_BROWSER']} if os.getenv('POTE_BROWSER') else {'channel':'chrome'}))
    ctx=browser.new_context(viewport={'width':1440,'height':900},accept_downloads=True,offline=True)
    page=ctx.new_page(); page.set_default_timeout(10000); e=[];page.on('pageerror',lambda x:e.append(str(x)))
    P=page.evaluate
    scene=lambda: page.locator('.vid-scene').first.click()
    chapter=lambda title: page.locator('.vid-side details').filter(has=page.locator('summary:text-is("' + title + '")'))
    def fold(title):
        o=chapter(title)
        if o.get_attribute('open') is None:o.locator('summary').click()
        return o
    def edit(o,label,value):
        loc=o.get_by_role('spinbutton',name=label,exact=True)
        loc.fill(str(value));loc.press('Tab')
        page.wait_for_timeout(100)
    def open_preset(o):
        o.get_by_role('button',name='MV 프리셋 불러오기…',exact=True).click()
        return page.get_by_role('dialog',name='MV 프리셋 · 부분 적용')
    def rendered():
        return P(R)
    try:
        page.goto(PAGE.as_uri());page.click('text="아니요"')
        # Two-second legacy fixture with no MV2 fields; rendered using bundled editor.
        p=OUT/'base.png'
        import base64
        raw=P("""() => {
          const c=document.createElement('canvas');c.width=320;c.height=180;
          const g=c.getContext('2d');g.fillStyle='#492339';g.fillRect(0,0,320,180);
          g.fillStyle='#147475';g.fillRect(0,25,120,110);
          g.fillStyle='#debba0';g.fillRect(115,85,75,80);
          return c.toDataURL().split(',')[1];
        }""")
        p.write_bytes(base64.b64decode(raw))
        with page.expect_file_chooser() as fc:page.click('[aria-label="그림 넣기"]')
        fc.value.set_files(str(p));page.wait_for_function('__potato.state.project.media.length===1')
        page.keyboard.press('Alt+3');page.wait_for_selector('.vid-room')
        page.click('.media >> text="base.png"');page.click('.vid-bar >> text=고른 그림 넣기')
        scene()
        P("__potato.video.addTextOver({text:'한글\\n日本語',x:64,y:45,fs:12,ain:null,color:'#ffffed'});")
        # Scope: only typeface. Same content/geometry/time/colors and untouched scene.
        old_scene,old_line,legacy_hash=P(SC),P(L),rendered()
        t=fold('MV 프리셋 · 글자 편집')
        d=open_preset(t)
        d.get_by_role('button',name='선택 해제').click()
        d.get_by_label('프리셋 글꼴·굵기',exact=True).check()
        d.get_by_role('button',name='선택 항목 적용').click()
        assert P(L+'.mvWeight')==700 and P(SC)==old_scene
        assert all(P(L).get(k)==v for k,v in old_line.items())
        page.keyboard.press('Control+z');assert P(L)==old_line and rendered()==legacy_hash
        # Existing text gets direction and spacing, but content and key placement still stay.
        page.locator('.vid-chip.over').first.click()
        d=open_preset(fold('MV 프리셋 · 글자 편집'))
        d.get_by_role('button',name='선택 항목 적용').click()
        assert P(L+'.mvFlow')=='vertical' and P(L+'.text')==old_line['text'] and P(L+'.x')==old_line['x']
        t=fold('MV 프리셋 · 글자 편집')
        edit(t,'자간',16);edit(t,'글자 채움 진하기',35)
        assert P(L+'.mvSpacing')==.16 and P(L+'.mvFill')==.35
        a=rendered()
        t.get_by_label('글 쓰는 방향',exact=True).select_option('horizontal')
        assert rendered()!=a
        t=fold('MV 프리셋 · 글자 편집');t.get_by_label('글 쓰는 방향',exact=True).select_option('vertical')
        # Scene color only; original text and camera stay intact, no layer is added.
        scene(); s=fold('MV 프리셋 · 장면 편집'); d=open_preset(s)
        d.get_by_label('MV 프리셋',exact=True).select_option('duplex')
        d.get_by_role('button',name='선택 해제').click()
        d.get_by_label('프리셋 색감',exact=True).check()
        d.get_by_role('button',name='선택 항목 적용').click()
        assert P(SC+'.mvGrade.look')=='split' and P(SC+'.mvCam === undefined') and P(SEQ+'.overs.length')==1
        s=fold('MV 프리셋 · 장면 편집');edit(s,'색감 강도',53);edit(s,'분할 위치',34)
        assert P(SC+'.mvGrade.amount')==.53 and P(SC+'.mvGrade.split')==.34
        # Name a capture from selected lyric and active scene; no text content should be captured.
        page.locator('.vid-chip.over').first.click()
        d=open_preset(fold('MV 프리셋 · 글자 편집'))
        d.get_by_role('button',name='현재 값을 내 프리셋으로…').click()
        nd=page.get_by_role('dialog',name='MV 프리셋 이름')
        nd.get_by_role('textbox').fill('내 시차 스타일'); nd.get_by_role('button',name='저장',exact=True).click()
        page.wait_for_function("__potato.settings.get('mvStudioPresets')?.length===1")
        vault=P("__potato.settings.get('mvStudioPresets')[0]")
        assert vault['value']['scene']['mvGrade']['split']==.34 and vault['value']['text']['mvSpacing']==.16
        assert 'text' not in vault['value']['text'] and 't0' not in vault['value']['text']
        d.get_by_role('button',name='취소').click()
        # Full preset / new editable text. Existing phrase stays and one undo removes all new pieces.
        filled=P(L)
        scene();d=open_preset(fold('MV 프리셋 · 장면 편집'))
        d.get_by_label('MV 프리셋',exact=True).select_option('outline')
        d.get_by_label('글자 적용 대상',exact=True).select_option('new')
        d.get_by_role('button',name='가능한 항목 모두').click()
        d.get_by_role('button',name='선택 항목 적용').click()
        assert P(SEQ+'.overs.length')==2 and P(SC+'.mvFrame.kind')=='dots' and P(SC+'.mvCam.length')==5
        assert P(L)==filled
        page.keyboard.press('Escape');page.locator('.vid-side textarea[aria-label="얹는 글자"]').blur()
        page.keyboard.press('Control+z')
        assert P(SEQ+'.overs.length')==1 and P(SC+'.mvGrade.split')==.34 and P(SC+'.mvCam === undefined')
        page.keyboard.press('Control+Shift+z'); assert P(SC+'.mvCam.length')==5
        # Edit the pulse timing by frame through the actual selected title inspector.
        page.locator('.vid-chip.over').filter(has_text='글자를 적어 주세요').click()
        q=fold('MV 프리셋 · 글자 편집')
        assert q.get_by_label('짧은 채움 강조',exact=True).is_checked()
        edit(q,'채움 강조 시작',9);edit(q,'채움 강조 길이',4);edit(q,'글자 모션 프레임 간격',2)
        pbeats=P(SEQ+'.overs[1]')
        assert pbeats['mvBeatAt']==9 and pbeats['mvBeatFrames']==4 and pbeats['mvCadence']==2
        before=P(SEQ); salted=rendered()
        page.wait_for_function('__potato.state.saved');page.reload()
        page.wait_for_function('window.__potato && __potato.video && '+SEQ)
        page.keyboard.press('Alt+3');page.wait_for_selector('.vid-room')
        page.wait_for_function('__potato.state.bitmaps.has('+SC+'.mediaId)')
        assert P(SEQ)==before and rendered()==salted and P("__potato.settings.get('mvStudioPresets')[0]")==vault
        # Full backup roundtrip for new schema using file commands.
        with page.expect_download() as dl:P("()=>{__potato.run('file.backup')}")
        file=OUT/'mvstudio-test-project.zip';dl.value.save_as(file)
        assert zipfile.is_zipfile(file)
        # Actually encode new frame/outline + camera path.
        if P("__potato.enc.canMp4()"):
            page.click('.vid-bar >> text=내보내기')
            page.click('.choice-item >> text=영상 (MP4)')
            with page.expect_download(timeout=60000) as dl:page.click('.dlg-foot >> text=내보내기')
            out=OUT/'mvstudio-test.mp4';dl.value.save_as(out)
            assert out.read_bytes()[4:8]==b'ftyp';print('MP4',out.stat().st_size)
        assert not e,e
    except Exception:
        print('errors',e);page.screenshot(path=OUT/'error.png');raise
    finally:
        browser.close()
print('통과')
