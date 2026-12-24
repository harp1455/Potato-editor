"""작은 오류 묶음 (베타 15 검수): 위쪽 도구 줄 넘침, 꺾이는 글자, 따라다니는 안내, 고치기 붓 이름, 잘리는 돌리기 손잡이, 겹치는 알림, 잘리는 도움말, 없는 기능 안내"""
import os
import sys
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)


FAIL = []


def ok(c, what, *more):   # 하나가 틀려도 끝까지 보고 마지막에 한꺼번에 알려요
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:400] for m in more]), flush=True)
    if not c: FAIL.append(what)


PIC = """async (a) => { const c = document.createElement('canvas'); c.width = a[0]; c.height = a[1]; const g = c.getContext('2d'); g.fillStyle = '#7a90b8'; g.fillRect(0, 0, c.width, c.height);
  const b = await new Promise(r => c.toBlob(r)); await __potato.image.importFiles([new File([b], '그림.png', { type: 'image/png' })], { asNew: true }); }"""
# 위쪽 줄에서 오른쪽 끝을 넘어간 것들 (넘기기 단추는 빼고)
OVER = """(() => { const o = document.querySelector('.optbar'), R = o.getBoundingClientRect();
  return { over: [...o.children].filter(e => e.offsetWidth && !e.matches('.opt-more')).filter(e => e.getBoundingClientRect().right > R.right + .5).map(e => e.textContent.trim().slice(0, 12)), w: o.scrollWidth, c: o.clientWidth, more: !!(o.querySelector('.opt-more') || {}).offsetWidth }; })()"""
# 두 줄로 꺾인 글자: 한 줄 높이의 1.6배를 넘으면 꺾인 것
WRAP = """sel => [...document.querySelectorAll(sel)].filter(e => { if (!e.offsetWidth) return false; const r = document.createRange(); r.selectNodeContents(e); const tops = new Set([...r.getClientRects()].filter(q => q.width > 1).map(q => Math.round(q.top / 6))); return tops.size > 1; }).map(e => e.textContent)"""


def start(pw, w=1440, h=900, lab=None):
    br = pw.chromium.launch(channel='chrome'); page = br.new_context(viewport={'width': w, 'height': h}).new_page(); page.set_default_timeout(15000); page.errs = []
    if lab: page.add_init_script("window.__poteLab = " + lab)
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.keys")
    return br, page


def done(br, page):
    assert not page.errs, page.errs
    br.close()


def s1(pw):   # 노트북 화면(1366·1440)에서 위쪽 도구 줄이 넘치지 않아요
    for w, h in [(1366, 768), (1440, 900)]:
        br, page = start(pw, w, h); P(page, PIC, [1216, 832]); page.wait_for_timeout(300); P(page, "__potato.settings.set('coachCover', true)")
        bad = {}
        for t in ['move', 'crop', 'rect', 'wand', 'magic', 'sam', 'brush', 'eraser', 'cover', 'cfill', 'fix', 'mask', 'fill', 'gradient', 'text', 'shape', 'eyedrop']:
            P(page, "t => __potato.run('tool.' + t)", t); page.wait_for_timeout(60); r = P(page, OVER)
            if r['over'] or r['w'] > r['c'] + 1: bad[t] = r
        ok(not bad, f'{w}: 도구 17가지 모두 위쪽 줄에 다 들어가요', bad)
        P(page, "__potato.run('tool.cover')"); page.wait_for_timeout(80)
        for t in ['자동 흰칠', '가린 곳 지우개']:
            b = page.locator('.optbar button', has_text=t).bounding_box(); o = page.locator('.optbar').bounding_box()
            ok(b and b['x'] >= o['x'] and b['x'] + b['width'] <= o['x'] + o['width'], f"{w}: '{t}' 단추가 보여요", b, o)
        ok(P(page, "(() => { const t = document.querySelector('.tools'); return [...t.children].every(e => e.getBoundingClientRect().bottom <= t.getBoundingClientRect().bottom); })()"), f'{w}×{h}: 왼쪽 도구가 모두 보여요')
        if w == 1366:   # 아주 좁으면 넘기기 단추가 나와요
            page.set_viewport_size({'width': 1000, 'height': 700}); page.wait_for_timeout(200); r = P(page, OVER); ok(r['more'] and r['over'], '아주 좁으면 넘기기 단추가 나와요', r)
            page.click('.opt-more'); page.wait_for_timeout(400)
            b = page.locator('.optbar button', has_text='자동 흰칠').bounding_box(); m = page.locator('.opt-more').bounding_box(); ok(b['x'] + b['width'] <= m['x'] + 1, "누르면 뒤쪽 단추가 보여요", b, m)
            page.click('.opt-more'); page.wait_for_timeout(400); ok(P(page, "document.querySelector('.optbar').scrollLeft") == 0, '한 번 더 누르면 처음으로 돌아가요')
            ok(P(page, "(() => { const t = document.querySelector('.tools'); return [...t.children].every(e => e.getBoundingClientRect().bottom <= t.getBoundingClientRect().bottom); })()"), '낮은 화면(700)에서도 왼쪽 도구가 모두 보여요')
            page.set_viewport_size({'width': 1900, 'height': 900}); page.wait_for_timeout(200); r = P(page, OVER)
            ok(not r['more'] and page.locator('.optbar .opt-name').is_visible() and page.locator('.optbar').inner_text().find('가장자리 부드럽게') >= 0, '넓히면 원래 이름과 넓이로 돌아와요', r)
        done(br, page)


def s2(pw):   # 고치기 붓 이름, 가리기 붓 첫 안내, 돌리기 손잡이
    br, page = start(pw); P(page, PIC, [800, 1400]); page.wait_for_timeout(300)
    P(page, "__potato.run('tool.fix')"); page.wait_for_timeout(80); name = page.locator('.optbar .opt-name').inner_text(); ok('고치기 붓' in name and '가리기' not in name, '고치기 붓을 고르면 이름도 고치기 붓', name)
    P(page, "__potato.run('tool.cover')"); page.wait_for_selector('.coach')
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(150); ok(page.locator('.coach').count() == 0, '첫 안내가 다른 작업실까지 따라가지 않아요')
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(100); P(page, "__potato.run('tool.move')"); P(page, "__potato.run('tool.cover')"); page.wait_for_selector('.coach')
    P(page, "__potato.run('tool.brush')"); page.wait_for_timeout(150); ok(page.locator('.coach').count() == 0, '다른 도구로 바꿔도 안내가 닫혀요')
    for size in ([800, 1400], [1600, 700], [1000, 1000]):
        P(page, PIC, size); page.wait_for_timeout(250); P(page, "__potato.run('view.fit')"); page.wait_for_timeout(80)
        v = P(page, "(() => { const v = __potato.image.view, P0 = __potato.state.project, c = P0.canvases.find(x => x.id === P0.activeCanvas), w = document.querySelector('.viewport-wrap'); return { top: v.oy, bottom: w.clientHeight - v.oy - c.h * v.zoom, left: v.ox }; })()")
        ok(v['top'] >= 28 and v['bottom'] >= 12, f'{size}: 화면에 맞추면 돌리기 손잡이(위 27px)까지 보여요', v)
    done(br, page)


def s3(pw):   # 같은 알림은 하나만, 아래 줄 도움말은 말줄임표와 전체 글
    br, page = start(pw); P(page, PIC, [800, 1400]); page.wait_for_timeout(300)
    P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
    P(page, "for (let i = 0; i < 3; i++) __potato.toast('같은 알림이에요.')"); ok(page.locator('.toast', has_text='같은 알림이에요.').count() == 1, '같은 알림은 하나만 보여요')
    P(page, "__potato.toast('다른 알림이에요.')"); ok(page.locator('.toast').count() == 2, '다른 알림은 따로 보여요')
    P(page, "__potato.toast('같은 알림이에요.', 'err')"); ok(page.locator('.toast').count() == 3, '오류 알림은 보통 알림과 합치지 않아요')
    page.set_viewport_size({'width': 1100, 'height': 800}); P(page, "__potato.run('tool.cover')"); page.wait_for_timeout(120)
    r = P(page, "(() => { const e = document.querySelector('.st-hint'), s = getComputedStyle(e); return { cut: e.scrollWidth > e.clientWidth, title: e.title, text: e.textContent, dots: s.textOverflow === 'ellipsis' && s.display === 'block' }; })()")
    ok(r['cut'] and r['dots'] and r['title'] == r['text'], '도움말이 길면 말줄임표가 붙고, 올려 두면 전체 글이 보여요', r)
    done(br, page)


def s4(pw):   # 꺾이는 글자: 컷 빠른 단추, MV 프리셋 창, 부위별 나누기 창
    br, page = start(pw, 1280, 800, '{ character: true }'); P(page, PIC, [600, 800]); page.wait_for_timeout(200)
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(300)
    P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(200); page.click('.cut-bar .insert-btn'); page.click('.menu-item >> text=말풍선'); page.wait_for_selector('textarea.cut-edit'); page.keyboard.type('안녕'); page.keyboard.press('Escape'); page.wait_for_timeout(200)
    page.wait_for_selector('.quickbar .qb-item'); w = P(page, WRAP, '.quickbar .qb-item'); ok(not w, '컷 빠른 단추 글자가 한 줄이에요', w)
    q = page.locator('.quickbar').bounding_box(); ok(q['height'] <= 40, '빠른 단추 줄이 한 줄 높이예요', q)
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(200); P(page, "__potato.run('ai.parts')"); page.wait_for_selector('.dlg >> text=부위별로 레이어 나누기')
    w = P(page, WRAP, '.dlg .field > span:first-child'); ok(not w, '부위별 나누기 창 이름표가 한 줄이에요', w); page.keyboard.press('Escape')
    P(page, "__potato.settings.set('room', 'video')"); page.wait_for_timeout(300); P(page, "__potato.video.placeFromBin([__potato.state.project.media[0].id])"); page.wait_for_timeout(300)
    page.locator('.vid-scene').first.click(); page.wait_for_timeout(200)
    P(page, "[...document.querySelectorAll('button')].find(b => b.textContent.includes('MV 프리셋 불러오기')).click()"); page.wait_for_selector('.mv-preset-dialog')
    names = P(page, "[...document.querySelectorAll('.mv-preset-dialog label.field')].map(l => { const r = document.createRange(); r.selectNodeContents(l.firstChild); return [l.firstChild.textContent, new Set([...r.getClientRects()].map(q => Math.round(q.top / 6))).size]; })")
    ok(len(names) == 2 and all(n == 1 for _, n in names), 'MV 프리셋 창 이름표가 한 줄이에요', names)
    done(br, page)


def s5(pw):   # 없는 기능 안내: 뺀 기능은 사용법·설정·캐릭터 작업실에 안 나와요
    TXT = "__potato.keys.help().map(([t, r]) => [t, r.map(x => x.join(' ')).join('\\n')])"
    br, page = start(pw)
    H = P(page, TXT); heads = [t for t, _ in H]; allt = '\n'.join(t + '\n' + b for t, b in H)
    ok(not [t for t in heads if '직접 가르치기' in t or 'Training' in t], '사용법에 뺀 기능(흰칠 모델 가르치기·Training Studio) 장이 없어요', heads)
    ok('캐릭터 작업실' not in heads, '실험실에서 캐릭터를 끄면 사용법에 캐릭터 작업실 장이 없어요')
    # '내 검열 모델' 칸 자체는 남은 기능이라 사용법(AI 도구)에 넣는 법이 있어요. 뺀 '직접 가르치기' 장의 글(결과 파일 이름)만 없어야 해요
    for bad in ['내-찾기-모델.onnx', '정답 고치기', '학습 데이터', '그동안 그 영상의 소리는 꺼져요', '얹은 영상의 소리는 아직', '16가지\'(예능']: ok(bad not in allt, f"사용법에 '{bad}'이(가) 없어요", [l for l in allt.split('\n') if bad in l][:2])
    n = P(page, "__potato.video.TPRE.length"); ok(f'빠른 꾸미기 {n}가지' in allt, f'빠른 꾸미기 {n}가지로 적혀 있어요')
    ok(P(page, "__potato.cmdTitle ? __potato.cmdTitle('video.addStyled') : [...__potato.cmds()].find(c => c.id === 'video.addStyled').title") == f'꾸민 글자 얹기… (빠른 꾸미기 {n}가지)', '명령 이름도 같은 수예요')
    P(page, "__potato.settings.set('room', 'video')"); page.wait_for_timeout(300); t = page.locator('.center').inner_text(); ok('이 줄로 끌어다 놓으면' in t and '캐릭터 작업실' not in t, '빈 영상 작업실에 캐릭터 작업실 안내가 없어요')
    P(page, "__potato.run('app.settings')"); page.wait_for_selector('.dlg'); page.click('.dlg >> text=실험실'); page.wait_for_timeout(150); lab = page.locator('.dlg').inner_text()
    ok('말소리를 받아 적고' not in lab and '박힌 자막' in lab, '영상 자막 번역 설명이 맞아요 (박힌 자막을 읽어요)')
    page.locator('.dlg button, .dlg [role=tab]').filter(has_text='AI 팩').first.click(); page.wait_for_timeout(200); ai = page.locator('.dlg').inner_text()
    ok('내 검열 모델' in ai and '사용법의' not in ai, '내 검열 모델 칸은 그대로 두고 없는 안내만 빠졌어요'); ok('내 리깅 모델' not in ai, '캐릭터를 끄면 내 리깅 모델 칸이 없어요')
    done(br, page)

    br, page = start(pw, lab='{ character: true }'); P(page, PIC, [400, 600]); page.wait_for_timeout(200)
    heads = [t for t, _ in P(page, TXT)]; ok('캐릭터 작업실' in heads and not [t for t in heads if 'Training' in t], '캐릭터를 켜면 사용법에 캐릭터 작업실 장이 나와요')
    P(page, "__potato.settings.set('room', 'character')"); page.wait_for_selector('.char-room >> text=이 레이어 움직이기'); t = page.locator('.char-room').inner_text()
    ok('정답 고치기' not in t and '학습 데이터' not in t, '캐릭터 작업실에 뺀 기능 단추가 없어요')
    P(page, "__potato.settings.set('room', 'video')"); page.wait_for_timeout(300); ok('캐릭터 작업실에서 만든 움직임도' in page.locator('.center').inner_text(), '켜면 영상 작업실 안내에도 나와요')
    P(page, "__potato.run('app.settings')"); page.wait_for_selector('.dlg'); page.locator('.dlg button, .dlg [role=tab]').filter(has_text='AI 팩').first.click(); page.wait_for_timeout(200); t = page.locator('.dlg').inner_text()
    ok('내 리깅 모델' in t and '견주기' not in t and '학습 자료 내보내기' not in t, '내 리깅 모델 칸에 뺀 기능(견주기·학습 자료)이 없어요')
    done(br, page)


with sync_playwright() as pw:
    for i, f in enumerate([s1, s2, s3, s4, s5], 1):   # 뒤에 번호를 적으면 그 묶음만 (고칠 때)
        if len(sys.argv) > 1 and str(i) not in sys.argv[1:]: continue
        try: f(pw)
        except Exception as e: ok(False, f'{i}번 묶음이 끝까지 돌지 못했어요', str(e))
assert not FAIL, FAIL
print('통과')
