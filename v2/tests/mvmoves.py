# mvmoves: 실제 화면에서 새 프레임 연출 고르기, 둘러보기 창, 끝 처리·글자 순서·박자 맞추기, 저장·되돌리기·출력.
import os, sys, tempfile, base64
from pathlib import Path
from playwright.sync_api import sync_playwright

OUT = Path(sys.argv[1] if len(sys.argv)>1 else tempfile.mkdtemp()).resolve()
OUT.mkdir(parents=True,exist_ok=True)
PAGE = Path(__file__).resolve().parents[2] / 'dist' / '포테스튜디오.html'
SEQ='__potato.state.project.sequences[0]'
T=SEQ+'.overs[0]'
I=SEQ+'.overs[1]'
R="""(t) => {
 const s=__potato.video.seqOf(), c=document.createElement('canvas');c.width=320;c.height=180;
 const g=c.getContext('2d');__potato.video.renderSeq(g,s,t,c.width,c.height);
 return [...g.getImageData(0,0,c.width,c.height).data].reduce((a,x)=>(a*31+x)>>>0,0);
}"""
with sync_playwright() as pw:
    browser = pw.chromium.launch(**({'executable_path':os.environ['POTE_BROWSER']} if os.getenv('POTE_BROWSER') else {'channel':'chrome'}))
    ctx=browser.new_context(viewport={'width':1440,'height':900},accept_downloads=True,offline=True)
    page=ctx.new_page(); page.set_default_timeout(10000); e=[];page.on('pageerror',lambda x:e.append(str(x)))
    P=page.evaluate
    def fold():
        o=page.locator('.vid-side details').filter(has=page.locator('summary:text-is("프레임 연출 · 객체와 글자")'))
        if o.get_attribute('open') is None:o.locator('summary').click()
        return o
    def edit(label,value):
        loc=fold().get_by_role('spinbutton',name=label,exact=True)
        loc.fill(str(value));loc.press('Tab');page.wait_for_timeout(100)
    pick=lambda label,value:(fold().get_by_label(label,exact=True).select_option(value),page.wait_for_timeout(80))
    try:
        page.goto(PAGE.as_uri());page.click('text="아니요"')
        p=OUT/'base.png'
        p.write_bytes(base64.b64decode(P("""() => {
          const c=document.createElement('canvas');c.width=320;c.height=180;
          const g=c.getContext('2d');g.fillStyle='#31203f';g.fillRect(0,0,320,180);
          g.fillStyle='#e7a3c4';g.fillRect(40,30,120,110);g.fillStyle='#fff2d0';g.fillRect(190,60,90,90);
          return c.toDataURL().split(',')[1];
        }""")))
        with page.expect_file_chooser() as fc:page.click('[aria-label="그림 넣기"]')
        fc.value.set_files(str(p));page.wait_for_function('__potato.state.project.media.length===1')
        page.keyboard.press('Alt+3');page.wait_for_selector('.vid-room')
        page.click('.media >> text="base.png"');page.click('.vid-bar >> text=고른 그림 넣기')
        P("__potato.video.addTextOver({text:'잔광이 머무는 밤',x:50,y:40,fs:11,ain:null,color:'#fff9ee'});")
        P("()=>{const s=__potato.video.seqOf();s.overs[0].t0=0;s.overs[0].dur=3;s.overs.push({id:'pic',t0:0,dur:3,x:50,y:72,size:24,opacity:1,mediaId:s.scenes[0].mediaId});s.scenes[0].dur=3;__potato.video.seek(0)}")
        plain=[P(R,t) for t in (0,.25,1,2.9)]
        # 글자: 목록에서 고르면 새 조절 칸이 나오고 화면이 달라져요
        page.locator('.vid-chip.over').first.click()
        pick('프레임 연출','rise')
        assert P(T+'.mvCue')=='rise' and P(R,.25)!=plain[1]
        assert P(R,1.5)!=P(R,2.9), '다 나온 뒤에도 천천히 움직여야 해요'
        edit('잔움직임',0);assert P(T+'.mvAlive')==0 and P(R,1.5)==P(R,2.9), '잔움직임을 0으로 두면 멈춰요'
        held=[P(R,1.5),P(R,2.9)]
        # 프레임 드랍: 2프레임마다 한 번만 바뀌어요
        pick('프레임 드랍','2');assert P(T+'.mvDrop')==2
        assert P(R,10/24)==P(R,11/24) and P(R,10/24)!=P(R,12/24), '프레임 드랍은 2프레임씩 같은 그림이어야 해요'
        pick('프레임 드랍','');assert P(T+'.mvDrop === undefined')
        pick('글자 순서','back');edit('글자 간격',200)
        assert P(T+'.mvOrder')=='back' and P(T+'.mvStep')==200
        a=P(R,.3);pick('글자 순서','');assert P(T+'.mvOrder === undefined') and P(R,.3)!=a
        # 끝 처리: 나갈 때 거꾸로. 클립 한가운데는 그대로, 끝 무렵은 달라져요
        pick('끝 처리','mirror')
        assert P(T+'.mvEnd')=='mirror' and P(R,1.5)==held[0] and P(R,2.9)!=held[1]
        pick('끝 처리','loop');assert fold().get_by_role('spinbutton',name='반복 사이 쉼',exact=True).is_visible()
        edit('반복 사이 쉼',6);assert P(T+'.mvRest')==6
        # 박자 맞추기: 곡 빠르기 150에서 2박 = 0.8초 = 19.2f
        edit('곡 빠르기',150);assert P(SEQ+'.mvBpm')==150
        fold().get_by_role('button',name='2박',exact=True).click();page.wait_for_timeout(80)
        want=P("__potato.video.seqOf().overs[0].mvRate")
        assert 100<want<=400, want
        pick('끝 처리','');fold().get_by_role('button',name='클립 길이에 맞추기',exact=True).click();page.wait_for_timeout(80)
        assert P(T+'.mvRate')<60
        # 다른 연출을 고르면 조정값은 처음으로
        pick('프레임 연출','marker')
        assert P(T+'.mvCue')=='marker' and P(T+'.mvRate === undefined') and P(T+'.mvStep === undefined')
        fold().get_by_label('강조 색',exact=True).fill('#22ccaa');fold().get_by_label('강조 색',exact=True).dispatch_event('change')
        assert P(T+'.mvAccent')=='#22ccaa'
        # 둘러보기 창: 글자에 맞는 칸만, 누르면 바로 들어가고 한 번에 되돌려져요
        fold().get_by_role('button',name='연출 둘러보기…',exact=True).click()
        d=page.get_by_role('dialog',name='프레임 연출 둘러보기')
        n=d.locator('.vid-trt').count()
        assert n==1+P("__potato.video.cues().filter(r=>r[3]!=='image').length"), n
        assert d.locator('.vid-trt.on span').inner_text()=='글자 · 형광펜 긋기'
        d.locator('.vid-trt').filter(has_text='타자기와 커서').hover();page.wait_for_timeout(500)
        page.screenshot(path=OUT/'gallery-text.png')
        d.locator('.vid-trt').filter(has_text='통통 튀어나오기').click()
        assert P(T+'.mvCue')=='pop' and P(T+'.mvAccent === undefined')
        d.get_by_role('button',name='닫기',exact=True).last.click()
        page.keyboard.press('Control+z');assert P(T+'.mvCue')=='marker' and P(T+'.mvAccent')=='#22ccaa'
        page.keyboard.press('Control+Shift+z');assert P(T+'.mvCue')=='pop'
        # 그림: 글자 전용은 없고 그림 전용이 있어요
        page.locator('.vid-chip.over').nth(1).click()
        opts=fold().get_by_label('프레임 연출',exact=True).locator('option').all_inner_texts()
        assert '그림 · 사진처럼 내려놓기' in opts and '글자 · 타자기와 커서' not in opts and '공통 · 줌 펀치' in opts
        pick('프레임 연출','polaroid');edit('이동 거리',50)
        assert P(I+'.mvAmount')==50
        fold().get_by_role('button',name='연출 둘러보기…',exact=True).click()
        d=page.get_by_role('dialog',name='프레임 연출 둘러보기')
        d.locator('.vid-trt').filter(has_text='조각 맞추기').hover();page.wait_for_timeout(400)
        page.screenshot(path=OUT/'gallery-image.png')
        d.get_by_role('button',name='닫기',exact=True).last.click()
        # 앞뒤로 오가도 같은 시각에는 같은 장이 나와요 (프레임 사이에 남는 상태가 없어요)
        P("()=>{const s=__potato.video.seqOf();s.overs[0].mvCue='glitch';s.overs[1].mvCue='shutter'}")
        seen={}
        for t in (3/24,10/24,70/24,10/24,3/24,11/60,3/24):
            v=P(R,t);assert seen.setdefault(t,v)==v, t
        assert len(set(seen.values()))==4
        P("()=>{const s=__potato.video.seqOf();s.overs[0].mvCue='pop';s.overs[1].mvCue='polaroid'}")
        # 저장하고 다시 열어도 그대로
        before=P(SEQ);shot=P(R,.3)
        page.wait_for_function('__potato.state.saved');page.reload()
        page.wait_for_function('window.__potato && __potato.video && '+SEQ)
        page.keyboard.press('Alt+3');page.wait_for_selector('.vid-room')
        page.wait_for_function('__potato.state.bitmaps.has('+SEQ+'.scenes[0].mediaId)')
        assert P(SEQ)==before and P(R,.3)==shot
        # 모든 연출을 24·30·60fps로 그려도 오류가 없어요
        bad=P("""()=>{const s=__potato.video.seqOf(),c=document.createElement('canvas');c.width=160;c.height=90;const g=c.getContext('2d'),bad=[];
          for(const r of __potato.video.cues())for(const end of ['','mirror','exit','loop','bounce'])for(const hz of [24,30,60])for(const flow of ['horizontal','vertical']){
            const overs=s.overs.filter(o=>r[3]==='both'||(r[3]==='text')===(o.text!=null)).map(o=>({...o,mvCue:r[0],mvEnd:end,mvFlow:o.text!=null?flow:undefined,mvOrder:'random'}));
            try{for(let i=0;i<3*hz;i+=Math.ceil(hz/8))__potato.video.renderSeq(g,{...s,fps:hz,overs},i/hz,160,90)}catch(x){bad.push(r[0]+end+hz+String(x))}
          }return bad}""")
        assert not bad,bad
        if P("__potato.enc.canMp4()"):
            page.click('.vid-bar >> text=내보내기');page.click('.choice-item >> text=영상 (MP4)')
            with page.expect_download(timeout=60000) as dl:page.click('.dlg-foot >> text=내보내기')
            out=OUT/'mvmoves-test.mp4';dl.value.save_as(out)
            assert out.read_bytes()[4:8]==b'ftyp';print('MP4',out.stat().st_size)
        assert not e,e
    except Exception:
        print('errors',e);page.screenshot(path=OUT/'error.png');raise
    finally:
        browser.close()
print('통과')
