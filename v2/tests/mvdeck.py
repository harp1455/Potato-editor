"""MV 꾸미기 모음 (베타 15 검수 11번): 빠른 꾸미기·내 꾸밈·프레임 연출·MV 프리셋·공간 카메라를 한 창에서.
찾기(이름·찾는 말·첫소리), 묶음, 즐겨찾기(다시 열어도 남아요), 최근, 움직이는 미리보기, 예전 자리와 같은 대상·같은 되돌리기 한 번,
예전 단추·명령(연출 둘러보기, 꾸민 글자 얹기, 다섯 곳의 'MV 꾸미기 모음…')이 맞는 칸으로 열려요."""
import os
import sys
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
OUT = sys.argv[1] if len(sys.argv) > 1 else None
SQ = '__potato.state.project.sequences[0]'
T = SQ + '.overs[0]'   # 글자
I = SQ + '.overs[1]'   # 얹은 그림
SC = SQ + '.scenes[0]'
FAIL = []


def ok(c, what, *more):   # 하나가 틀려도 끝까지 보고 마지막에 한꺼번에 알려요
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:400] for m in more]), flush=True)
    if not c: FAIL.append(what)


PIC = """async () => { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); g.fillStyle = '#31203f'; g.fillRect(0, 0, 640, 360);
  g.fillStyle = '#e7a3c4'; g.fillRect(80, 60, 240, 220); g.fillStyle = '#fff2d0'; g.fillRect(380, 120, 180, 180);
  const b = await new Promise(r => c.toBlob(r)); await __potato.image.importFiles([new File([b], 'base.png', { type: 'image/png' })], { asNew: true }); }"""
R = """(t) => { const s = __potato.video.seqOf(), c = document.createElement('canvas'); c.width = 320; c.height = 180;
  const g = c.getContext('2d'); __potato.video.renderSeq(g, s, t, c.width, c.height); return [...g.getImageData(0, 0, c.width, c.height).data].reduce((a, x) => (a * 31 + x) >>> 0, 0); }"""
# 칸 그림에 바탕색 말고 다른 색이 그려졌는지 (빈 칸이 아닌지)
PAINTED = """sel => [...document.querySelectorAll(sel)].map(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, s = new Set(); for (let i = 0; i < d.length; i += 4 * 37) s.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); return s.size; })"""
DLG = '.dlg.mvk-dlg'
NAMES = "() => [...document.querySelectorAll('.dlg.mvk-dlg .vid-trt span')].map(s => s.textContent)"


def start(pw):
    br = pw.chromium.launch(channel='chrome'); page = br.new_context(viewport={'width': 1440, 'height': 900}).new_page(); page.set_default_timeout(15000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.video && __potato.video.mvdeck")
    return br, page


def main(pw):
    br, page = start(pw); P = lambda js, a=None: page.evaluate(js, a)
    P(PIC); page.wait_for_function('__potato.state.project.media.length === 1')
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    page.click('.media >> text="base.png"'); page.click('.vid-bar >> text=고른 그림 넣기')
    P("__potato.video.addTextOver({ text: '잔광이 머무는 밤', x: 50, y: 40, fs: 11, ain: null, color: '#fff9ee' })")
    P("() => { const s = __potato.video.seqOf(); s.overs[0].t0 = 0; s.overs[0].dur = 3; s.overs.push({ id: 'pic', t0: 0, dur: 3, x: 50, y: 72, size: 24, opacity: 1, mediaId: s.scenes[0].mediaId }); s.scenes[0].dur = 3; __potato.store.commit('준비'); __potato.video.seek(0); }")
    fold = lambda title: page.locator('.vid-side details').filter(has=page.locator('summary:text-is("%s")' % title))
    def opened(title):
        o = fold(title)
        if o.get_attribute('open') is None: o.locator('summary').click()
        return o
    tab = lambda: P("document.querySelector('.dlg.mvk-dlg .mvk-tab.on')?.dataset.tab || ''")
    hist = lambda: P("(h => [h.at, h.items[h.at] && h.items[h.at].label])(__potato.store.history)")   # 지금 기록 자리와 이름 (기록 하나에 자리 하나)
    def close():
        page.locator(DLG).get_by_role('button', name='닫기', exact=True).last.click(); page.wait_for_function("!document.querySelector('.dlg.mvk-dlg')")
    def go(t): page.click('%s .mvk-tab[data-tab="%s"]' % (DLG, t)); page.wait_for_timeout(120)
    tile = lambda name: page.locator(DLG + ' .vid-trt').filter(has=page.locator('span:text-is("%s")' % name))

    # ---- 1. 예전 '연출 둘러보기…' 단추 → 모음 창의 프레임 연출 칸 ----
    page.locator('.vid-chip.over').first.click()
    opened('프레임 연출 · 객체와 글자').get_by_role('button', name='연출 둘러보기…', exact=True).click()
    d = page.get_by_role('dialog', name='프레임 연출 둘러보기'); d.wait_for()
    ok(d.locator('.dlg-head h2').inner_text() == 'MV 꾸미기 모음' and tab() == 'cue', '연출 둘러보기는 모음 창의 프레임 연출 칸으로 열려요', tab())
    n_text = P("__potato.video.cues().filter(r => r[3] !== 'image').length")
    ok(d.locator('.vid-trt').count() == 1 + n_text, f'글자에 맞는 연출 {n_text}가지 + 끔 칸', d.locator('.vid-trt').count())
    ok(d.locator('.vid-trt.on span').inner_text() == '끔 · 기존 움직임', '지금 연출(없음)이 표시돼요')
    page.wait_for_timeout(1500)
    px = P(PAINTED, DLG + ' .vid-trt canvas')
    ok(len(px) == 1 + n_text and sum(1 for v in px if v > 3) >= len(px) - 1, '칸마다 미리보기 그림이 그려져요', px[:12])
    big0 = P("document.querySelector('.dlg.mvk-dlg .vid-trbig').toDataURL()")
    tile('글자 · 통통 튀어나오기').hover(); page.wait_for_timeout(120)
    a = P("document.querySelector('.dlg.mvk-dlg .vid-trt[data-k=\"cue:pop\"] canvas').toDataURL()"); page.wait_for_timeout(260)
    b = P("document.querySelector('.dlg.mvk-dlg .vid-trt[data-k=\"cue:pop\"] canvas').toDataURL()")
    ok(a != b, '칸에 마우스를 올리면 그 칸이 움직여요')
    ok(P("document.querySelector('.dlg.mvk-dlg .vid-trbig').toDataURL()") != big0 and '통통' in d.locator('.mvk-name').inner_text(), '큰 화면과 이름도 올린 칸으로 바뀌어요')
    if OUT: page.screenshot(path=os.path.join(OUT, 'deck-cue.png'))

    # ---- 2. 찾기: 이름·찾는 말·첫소리, 여러 낱말, 없으면 알려 줘요 ----
    q = d.get_by_label('꾸미기 찾기')
    ok(P("document.activeElement && document.activeElement.getAttribute('aria-label')") == '꾸미기 찾기', '창이 열리면 바로 찾기 칸에 적을 수 있어요')
    q.fill('튀어나오기'); page.wait_for_timeout(150); got = P(NAMES)
    ok('글자 · 통통 튀어나오기' in got and '04 · 튀어나왔다 위로 떠나기' in got and got[0] == '글자 · 통통 튀어나오기' and len(got) <= 6, "'튀어나오기'로 찾으면 이름에 든 것이 먼저", got)
    ok('찾은 것' in d.locator('.mvk-count').inner_text() and tab() == '', '찾는 동안은 모든 묶음에서 찾아요')
    q.fill('ㅌㅌ'); page.wait_for_timeout(150); got = P(NAMES)
    ok('글자 · 통통 튀어나오기' in got and '한 글자씩 통통' in got, "자음만 적어도(ㅌㅌ) 찾아요: 연출과 빠른 꾸미기 함께", got)
    q.fill('띠 타자'); page.wait_for_timeout(150); got = P(NAMES)
    ok('05 · 띠를 늘이며 타자' in got and '글자 · 형광펜 긋기' not in got, '두 낱말은 둘 다 맞는 것만', got)
    q.fill('카메라'); page.wait_for_timeout(150); got = P(NAMES)
    ok('가로 시차 이동' in got and '천천히 다가가기' in got, '카메라 경로도 같은 창에서 찾아요', got)
    q.fill('없는말xyz'); page.wait_for_timeout(150)
    ok(d.locator('.vid-trt').count() == 0 and d.locator('.mvk-empty').is_visible(), '없으면 다른 말로 찾아보라고 알려 줘요')
    q.fill(''); page.wait_for_timeout(150)
    ok(tab() == 'cue' and d.locator('.vid-trt').count() == 1 + n_text, '찾기를 비우면 보던 칸으로 돌아와요')

    # ---- 3. 고르기: 예전과 같은 대상, 되돌리기 한 번, 같은 그림 ----
    q.fill('튀어나오기'); page.wait_for_timeout(120); h0 = hist()
    tile('글자 · 통통 튀어나오기').click(); page.wait_for_timeout(100)
    h1 = hist()
    ok(P(T + '.mvCue') == 'pop' and h1[0] == h0[0] + 1 and h1[1] == '프레임 연출 선택', '누르면 고른 글자에 바로 들어가고 기록은 한 번 (예전과 같은 이름)', P(T + '.mvCue'), h0, h1)
    ok(P("__potato.settings.get('mvRecent')")[0] == 'cue:pop', '최근에 들어가요')
    viaDeck = P(R, .25); close()
    page.keyboard.press('Control+z'); ok(P(T + '.mvCue === undefined'), '되돌리기 한 번에 원래대로')
    opened('프레임 연출 · 객체와 글자').get_by_label('프레임 연출', exact=True).select_option('pop'); page.wait_for_timeout(100)
    ok(P(R, .25) == viaDeck and hist()[1] == '프레임 연출 선택', '오른쪽 칸 목록으로 고른 것과 같은 그림·같은 기록')

    # ---- 4. 묶음 ----
    page.keyboard.press('Escape'); page.locator('.vid-chip.over').first.click(); P("__potato.run('video.mvDeck')"); page.wait_for_selector(DLG); d = page.locator(DLG)
    ok(tab() == 'all', '메뉴로 처음 열면 전체 칸', tab())
    go('in'); got = P(NAMES); ok('글자 · 줄 밑에서 올라오기' in got and '글자 · 물결 타기' not in got and '예능 자막' in got, '글자 등장: 나타나는 연출·꾸밈 (계속 흔들리는 것은 빼고)', got[:8])
    go('out'); got = P(NAMES); ok('04 · 튀어나왔다 위로 떠나기' in got and '경첩 퇴장' in got and '글자 · 줄 밑에서 올라오기' not in got, '글자 퇴장', got)
    go('live'); got = P(NAMES); ok('글자 · 물결 타기' in got and '공통 · 박자 맥박' in got and '네온 사인' in got, '잔움직임', got)
    go('shape'); got = P(NAMES); ok('글자 · 형광펜 긋기' in got and '02 · 오른쪽으로 여는 띠' in got and '글자 · 통통 튀어나오기' not in got, '도형·띠', got)
    go('pic'); got = P(NAMES); ok('공통 · 원으로 열기' in got and '그림 · 사진처럼 내려놓기' not in got and '글자 · 타자기와 커서' not in got, '그림·화면: 글자에 쓸 수 있는 공통 연출만 (그림 전용은 빼요)', got)
    ok(P("document.querySelector('.dlg.mvk-dlg .mvk-list').classList.contains('mixed')"), '섞인 칸에는 종류 이름이 보여요')
    go('cam'); got = P(NAMES); ok(got[0] == '카메라 경로 없음' and '가로 시차 이동' in got and len(got) == 7, '카메라: 끄기 + 경로 6가지', got)
    go('color'); ok(d.locator('.mvk-sec').all_inner_texts() == ['장면 색감', 'MV 색감', '화면 장식'], '색·장식은 세 묶음으로', d.locator('.mvk-sec').all_inner_texts())
    go('fav'); ok(d.locator('.mvk-empty').is_visible() and '☆' in d.locator('.mvk-empty').inner_text(), '즐겨찾기가 없으면 ☆를 누르라고 알려 줘요')
    go('recent'); ok(P(NAMES)[:1] == ['글자 · 통통 튀어나오기'], '최근 칸: 새것부터', P(NAMES))

    # ---- 5. 즐겨찾기: ★, 다시 열어도 그대로 ----
    go('live'); star = page.locator(DLG + ' .mvk-cell').filter(has=page.locator('span:text-is("글자 · 물결 타기")')).locator('.mvk-star')
    ok(star.get_attribute('aria-pressed') == 'false' and star.inner_text() == '☆', '처음엔 빈 별')
    star.click(); page.wait_for_timeout(80)
    ok(P("__potato.settings.get('mvFavs')") == ['cue:wave'] and star.get_attribute('aria-pressed') == 'true' and star.inner_text() == '★', '★를 누르면 즐겨찾기에 들어가요')
    ok(P("__potato.video.seqOf().overs[0].mvCue") == 'pop', '★를 눌러도 연출은 바뀌지 않아요')
    go('cam'); page.locator(DLG + ' .mvk-cell').filter(has=page.locator('span:text-is("가로 시차 이동")')).locator('.mvk-star').click()
    go('fav'); ok(P(NAMES) == ['가로 시차 이동', '글자 · 물결 타기'], '즐겨찾기 칸: 새로 누른 것부터', P(NAMES))
    ok('2' in page.locator(DLG + ' .mvk-tab[data-tab="fav"] small').inner_text(), '묶음 옆에 개수')
    tile('가로 시차 이동').hover(); d.get_by_role('button', name='★ 즐겨찾기에서 빼기').click(); page.wait_for_timeout(80)
    ok(P(NAMES) == ['글자 · 물결 타기'] and P("__potato.settings.get('mvFavs')") == ['cue:wave'], '오른쪽 단추로도 뺄 수 있어요', P(NAMES))
    close(); P("__potato.store.commit('저장 전')"); page.wait_for_function('__potato.state.saved', timeout=20000); page.reload()
    page.wait_for_function("window.__potato && __potato.video && __potato.video.mvdeck && " + SQ); page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    page.wait_for_function('__potato.state.bitmaps.has(%s.mediaId)' % SC)
    ok(P("__potato.settings.get('mvFavs')") == ['cue:wave'], '다시 열어도 즐겨찾기가 남아요')
    page.locator('.vid-chip.over').first.click(); P("__potato.run('video.mvDeck')"); page.wait_for_selector(DLG); d = page.locator(DLG)
    ok(tab() == 'fav' and P(NAMES) == ['글자 · 물결 타기'], '메뉴로 열면 지난번에 보던 칸 (즐겨찾기)', tab(), P(NAMES))

    # ---- 6. 글자 꾸밈: 빠른 꾸미기·내 꾸밈을 고른 글자에 (예전과 같은 기록) ----
    P("__potato.settings.set('videoLooks', [{ id: 'lk1', name: '빨간 네온', look: { color: '#ff0000', sc: '#00ff00', sw: 20, glow: 30, glowColor: '#0000ff' } }])"); page.wait_for_timeout(100)
    go('look'); ok(d.locator('.mvk-sec').all_inner_texts() == ['빠른 꾸미기 18가지', '내 꾸밈'], '글자 꾸밈 칸: 빠른 꾸미기와 내 꾸밈 (저장하면 바로 보여요)', d.locator('.mvk-sec').all_inner_texts())
    text0 = P(T + '.text'); h0 = hist(); tile('네온 사인').click(); page.wait_for_timeout(80)
    o = P(T); ok(o['tfx'] == 'neon' and o['glow'] > 0 and o['text'] == text0 and o['mvCue'] == 'pop' and hist() == [h0[0] + 1, '빠른 꾸미기'], '빠른 꾸미기: 모양만 바뀌고 글·연출은 그대로, 기록 한 번', o, hist())
    tile('빨간 네온').click(); page.wait_for_timeout(80)
    o = P(T); ok(o['color'] == '#ff0000' and o['sw'] == 20 and o.get('tfx') is None and o['text'] == text0 and hist()[1] == '내 꾸밈 입히기', '내 꾸밈 입히기도 예전과 같아요', o)
    ok(d.locator('.vid-trt').count() == 19, '글자 꾸밈 칸은 18 + 내 꾸밈 1', d.locator('.vid-trt').count())
    go('mine'); ok(P(NAMES) == ['빨간 네온'], '내 것 칸')
    close(); page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); ok(P(T + '.tfx') is None and P(T + '.color') == '#fff9ee', '두 번 되돌리면 처음 모양')

    # ---- 7. 그림을 고르면 그림에 맞는 것만 ----
    page.locator('.vid-chip.over').nth(1).click(); P("__potato.run('video.mvDeck')"); page.wait_for_selector(DLG); d = page.locator(DLG)
    ok(P("document.querySelector('.dlg.mvk-dlg select[aria-label=\"넣을 곳\"]').value") == 'layer' and '고른 그림' in d.get_by_label('넣을 곳').inner_text(), '넣을 곳: 고른 그림')
    go('cue'); got = P(NAMES); ok('그림 · 사진처럼 내려놓기' in got and '글자 · 타자기와 커서' not in got and '공통 · 줌 펀치' in got, '그림 전용·공통 연출만', got[:6])
    go('look'); ok(d.locator('.vid-trt').count() == 0 and d.locator('.mvk-empty').is_visible() and P("document.querySelector('.dlg.mvk-dlg .mvk-tab[data-tab=\"look\"]').classList.contains('none')"), '글자 꾸밈은 비어 있다고 알려 줘요')
    go('cue'); tile('그림 · 사진처럼 내려놓기').click(); ok(P(I + '.mvCue') == 'polaroid' and P(T + '.mvCue') == 'pop', '고른 그림에만 들어가요')
    close()

    # ---- 8. 꾸민 글자 얹기 (예전 명령) → 글자 꾸밈 칸, 새 글자로 넣고 창을 닫아요 ----
    page.keyboard.press('Escape'); n0 = P(SQ + '.overs.length'); P("__potato.run('video.addStyled')"); page.wait_for_selector(DLG); d = page.locator(DLG)
    ok(tab() == 'look' and P("document.querySelector('.dlg.mvk-dlg select[aria-label=\"넣을 곳\"]').value") == 'new', '꾸민 글자 얹기는 글자 꾸밈 칸, 넣을 곳은 새 글자')
    page.click('.dlg .vid-pre >> text=타자기 자막'); page.wait_for_timeout(150)
    o = P(SQ + '.overs.at(-1)'); ok(P(SQ + '.overs.length') == n0 + 1 and o['text'] == '타자기 자막' and o['per'] == 'type' and o['box'] is True and page.locator(DLG).count() == 0, '새 글자로 넣고 창이 닫혀요', o)
    ok(hist()[1] == '꾸민 글자 얹기', '기록 이름도 예전과 같아요')
    page.wait_for_function("!__potato.video.view().playing", timeout=8000); page.keyboard.press('Escape'); page.wait_for_timeout(100)   # 새 글자의 글 칸에서 나와서 (예전처럼)
    page.keyboard.press('Control+z'); ok(P(SQ + '.overs.length') == n0, '되돌리기 한 번에 빠져요')
    # 새 글자로 연출을 넣을 수도 있어요 (끔 칸은 없어요)
    page.keyboard.press('Escape'); P("__potato.video.seek(0.5)"); P("__potato.run('video.addStyled')"); page.wait_for_selector(DLG); go('cue')
    ok(P(NAMES)[0] != '끔 · 기존 움직임', '새 글자에는 끔 칸이 없어요')
    tile('글자 · 도장 찍기').click(); page.wait_for_timeout(120)
    o = P(SQ + '.overs.at(-1)'); ok(o['mvCue'] == 'stamp' and o['text'] == '글자를 적어 주세요' and page.locator(DLG).count() == 0, '연출을 고르면 그 연출로 새 글자', o)
    page.wait_for_function("!__potato.video.view().playing", timeout=8000); page.keyboard.press('Escape'); page.wait_for_timeout(100)
    page.keyboard.press('Control+z'); ok(P(SQ + '.overs.length') == n0, '연출로 넣은 새 글자도 되돌리기 한 번에 빠져요')

    # ---- 9. 장면 쪽: 공간 카메라·색·MV 프리셋 (예전 칸의 단추로 열기) ----
    page.keyboard.press('Escape'); page.locator('.vid-scene').first.click()
    opened('MV 공간 카메라 · 2.5D').get_by_role('button', name='MV 꾸미기 모음…', exact=True).click(); page.wait_for_selector(DLG); d = page.locator(DLG)
    ok(tab() == 'cam' and d.locator('.vid-trt.on span').inner_text() == '카메라 경로 없음', 'MV 공간 카메라 칸의 단추 → 카메라 칸', tab())
    ok('1번 장면' in d.locator('.mvk-side').inner_text(), '어느 장면에 들어가는지 알려 줘요')
    h0 = hist(); tile('가로 시차 이동').click(); page.wait_for_timeout(100)
    cam = P(SC + '.mvCam'); ok(len(cam) == 2 and cam[0]['x'] == -7 and cam[1]['x'] == 7 and hist() == [h0[0] + 1, 'MV 카메라 경로'], '카메라 경로가 들어가요 (기록 한 번, 같은 이름)', cam, hist())
    ok(d.locator('.vid-trt.on span').inner_text() == '가로 시차 이동', '고른 칸이 표시돼요')
    go('color'); tile('보랏빛 비네트').click(); ok(P(SC + '.mvLook') == 'plum' and hist()[1] == 'MV 장면 색감', '장면 색감')
    tile('먹빛 대비').click(); ok(P(SC + '.mvGrade.look') == 'charcoal' and P(SC + '.mvLook === undefined') and hist()[1] == 'MV 색감', 'MV 색감을 고르면 장면 색감은 빠져요 (예전과 같게)')
    tile('판화 테두리').click(); ok(P(SC + '.mvFrame.kind') == 'etch' and hist()[1] == 'MV 화면 장식', '화면 장식')
    on = d.locator('.vid-trt.on span').all_inner_texts(); ok('먹빛 대비' in on and '판화 테두리' in on and '장면 색감 없음' not in on, '지금 들어간 것이 표시돼요', on)
    page.wait_for_timeout(600); px = P(PAINTED, DLG + ' .vid-trt canvas'); ok(all(v > 3 for v in px), '장면 칸도 미리보기가 그려져요', px)
    if OUT: page.screenshot(path=os.path.join(OUT, 'deck-color.png'))
    go('studio'); tile('두 패널과 교차 활자').click(); pd = page.get_by_role('dialog', name='MV 프리셋 · 부분 적용'); pd.wait_for()
    ok(pd.get_by_label('MV 프리셋', exact=True).input_value() == 'duplex', 'MV 프리셋은 그 프리셋으로 부분 적용 창이 열려요')
    pd.get_by_role('button', name='선택 항목 적용').click(); page.wait_for_timeout(100)
    ok(P(SC + '.mvGrade.look') == 'split' and page.locator(DLG).count() == 1, '부분 적용 뒤 모음 창은 그대로')
    close()
    for _ in range(5): page.keyboard.press('Control+z')
    ok(P(SC + '.mvCam === undefined') and P(SC + '.mvGrade === undefined') and P(SC + '.mvFrame === undefined') and P(SC + '.mvLook === undefined'), '고른 만큼 되돌리면 장면이 처음대로')

    # ---- 10. 다섯 곳의 단추 / 예전 단추는 그대로 ----
    page.locator('.vid-scene').first.click()
    opened('MV 프리셋 · 장면 편집').get_by_role('button', name='MV 꾸미기 모음…', exact=True).click(); page.wait_for_selector(DLG); ok(tab() == 'studio', 'MV 프리셋 · 장면 편집 → MV 프리셋 칸'); close()
    opened('MV 프리셋 · 장면 편집').get_by_role('button', name='MV 프리셋 불러오기…', exact=True).click()
    page.get_by_role('dialog', name='MV 프리셋 · 부분 적용').wait_for(); ok(page.locator(DLG).count() == 0, "'MV 프리셋 불러오기…'는 예전처럼 부분 적용 창"); page.keyboard.press('Escape')
    page.locator('.vid-chip.over').first.click()
    opened(P("'빠른 꾸미기 ' + __potato.video.TPRE.length + '가지'")).get_by_role('button', name='MV 꾸미기 모음…', exact=True).click(); page.wait_for_selector(DLG)
    ok(tab() == 'look' and P("document.querySelector('.dlg.mvk-dlg select[aria-label=\"넣을 곳\"]').value") == 'layer', '빠른 꾸미기 → 글자 꾸밈 칸 (고른 글자에)'); close()
    opened('내 꾸밈 1가지').get_by_role('button', name='MV 꾸미기 모음…', exact=True).click(); page.wait_for_selector(DLG); ok(tab() == 'mine', '내 꾸밈 → 내 것 칸'); close()
    opened('MV 프리셋 · 글자 편집').get_by_role('button', name='MV 꾸미기 모음…', exact=True).click(); page.wait_for_selector(DLG); ok(tab() == 'studio', 'MV 프리셋 · 글자 편집 → MV 프리셋 칸'); close()
    ok(P("__potato.cmds().some(c => c.id === 'video.mvDeck' && c.menu === '영상')") and P("__potato.cmds().find(c => c.id === 'video.addStyled').title") == '꾸민 글자 얹기… (빠른 꾸미기 18가지)', '메뉴 명령: 새 모음 + 예전 이름 그대로')
    ok(opened('빠른 꾸미기 18가지').locator('.vid-pre button').count() == 18, '오른쪽 칸의 빠른 꾸미기 단추도 그대로')

    # ---- 11. 깨진 설정이어도 열려요 ----
    P("__potato.settings.set('mvFavs', 'x'); __potato.settings.set('mvRecent', { a: 1 }); __potato.settings.set('mvDeckTab', '없는칸')")
    P("__potato.run('video.mvDeck')"); page.wait_for_selector(DLG)
    ok(tab() == 'all' and page.locator(DLG + ' .vid-trt').count() > 50, '깨진 즐겨찾기·최근·칸 값이면 빈 목록과 전체 칸으로 열려요', tab())
    page.locator(DLG + ' .mvk-star').first.click(); ok(len(P("__potato.settings.get('mvFavs')")) == 1, '그 뒤에도 ★가 돼요')
    close()
    ok(not page.errs, '화면 오류 없음', page.errs)
    br.close()


with sync_playwright() as pw:
    main(pw)
if FAIL:
    print('틀린 것:', FAIL); sys.exit(1)
print('통과')
