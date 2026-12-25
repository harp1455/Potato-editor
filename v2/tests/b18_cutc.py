# 검수 beta.17 고침 3차 시험: 대사 한꺼번에 넣기의 제목·회차 줄 (대사가 소리 없이 빠지지 않게, 줄마다 고르기), 들여 쓴 이름 되돌리기, '[지문]'
# 검수 번호 26, 27
import os
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, *a: page.evaluate(js, *a)
PG = "__potato.state.project.pages[0]"; ELS = PG + ".els"

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1280, 'height': 720}).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.cut && __potato.cutx && __potato.store")
    R = lambda s, o=None: P(page, "([s, o]) => __potato.cutx.script.parseScript(s, o || {})", [s, o])
    T = lambda s, o=None: [[i['text'], i['name'], i['kind'], i['blk']] for i in R(s, o)['items']]

    # ---- 26(3차): 앞 대사에 빈 줄 없이 이어진 줄은 '씬·장면·EP·S#·제N화'로 시작해도 대사 ----
    heads = ['씬 2', '장면 3', 'EP 3', 'S#2', '제2화', '제 5화', '3화', 'Scene 2']
    tails = ['다시 가 봐', '다시 찍어 줘', '같은 소리 하지 마', '보러 가', '들어가', '다시 해', '찍자', '가요', '끝났어', '좋았다', '어땠어?', '찍어라', '가자고', '하고 와', '다시 하면',
             '본 사람', '찍을 때', '할게', '봤지', '좋더라', '끝', '시작', '다시', '컷!', '대박', '진짜', '어때', '했음', '해 줄래', '좀 봐 봐']
    lost = []
    for hd in heads:
        for t in tails:
            line = hd + ' ' + t
            if T('민수: 가\n' + line + '\n지은: 나') != [['가', '민수', 'say', 0], [line, '민수', 'say', 0], ['나', '지은', 'say', 0]]: lost.append(line)
    assert not lost, lost
    # 덩어리 첫 줄이어도 문장처럼 끝나면 대사 (봐·줘·마·가·더라·어때 …, 영어 문장)
    for line in ['씬 3 다시 찍어 줘', '장면 2 다시 가 봐', '제2화 같은 소리 하지 마', 'EP 3 보러 가', 'S#3 다시 가', '씬 2 좋더라', '장면 3 어때', '씬 3 들어가', 'EP 3 하고 와',
                 'Episode 5 was great', 'Chapter 2 is boring']:
        for ctx in ['{}', '민수: 가\n\n{}']:
            r = R(ctx.format(line)); assert r['heads'] == [] and r['items'][-1]['text'] == line, (ctx, line, r['heads'])
    # 이름만 있는 줄 다음 줄은 그 사람의 대사 (빈 줄이 끼어도)
    assert T('지은:\n12화') == [['12화', '지은', 'say', 0]] and T('민수: 몇 화까지 봤어?\n지은:\n12화')[1] == ['12화', '지은', 'say', 0]
    assert T('민수:\n\n장면 2 다시 가 봐') == [['장면 2 다시 가 봐', '민수', 'say', 0]] and T('민수:\n씬 2') == [['씬 2', '민수', 'say', 0]]
    assert T('민수: 몇 화야?\n3화') == [['몇 화야?', '민수', 'say', 0], ['3화', '민수', 'say', 0]] and T('민수: 가자\n씬 3 들어가')[1] == ['씬 3 들어가', '민수', 'say', 0]
    # 진짜 제목 줄은 그대로: 대본 맨 앞, 빈 줄·나누기·제목 줄 바로 뒤
    for head in ['# 1화', '1화', '제2화 만남', '1화. 만남', '<2화>', '[3화]', '(2화)', 'S#3', 'S#1. 체육관', '씬 2', 'EP.1', 'Chapter 1', '## 2화 - 재회', '1화 - 다시 만난 날', '#1화', '#1화 만남']:
        for ctx in ['{}\n민수: 가', '지은: 나\n\n{}\n민수: 가', '지은: 나\n---\n{}\n민수: 가', '# 1부\n{}\n민수: 가']:
            r = R(ctx.format(head)); assert head in r['heads'] and r['items'][-1]['text'] == '가' and head not in [i['text'] for i in r['items']], (ctx, head, r['heads'])
    # 대사로는 안 쓰는 꼴('#', 'S#', 괄호에 싼 회차, '1화 - 제목')은 앞 대사에 이어져 있어도 제목이고 다음 컷
    for head in ['# 2화', '#2화', 'S#2. 탈의실', 'S#3', '<2화>', '(2화)', '[3화]', '1화 - 첫 만남', '씬 2: 체육관']:
        r = R('강태오: a\n' + head + '\n윤재혁: b'); got = [[i['text'], i['blk']] for i in r['items']]
        assert got == [['a', 0], ['b', 1]] and r['heads'] == [head] and r['alike'] == [], (head, got, r['heads'])
    assert R('S#1. 체육관\n강태오: 가\nS#2. 탈의실\n윤재혁: 나')['heads'] == ['S#1. 체육관', 'S#2. 탈의실']   # 빈 줄 없이 쓴 대본 꼴
    # 앞 대사에 이어져 대사로 넣은 제목 같은 줄은 alike로 알려요 (들여 쓴 줄·문장은 빼요)
    r = R('민수: 가\n씬 2\n지은: 나\n씬 2\n지은:\n12화\n  1화\n민수: 씬 3 다시 찍어 줘'); assert r['heads'] == [] and r['alike'] == ['씬 2', '씬 2', '12화'], r['alike']
    # 줄마다 고르기: says = 대사로 넣을 줄, heads = 제목으로 뺄 줄 (같은 글의 줄은 모두)
    S = '민수: 가\n씬 2\n지은: 나\n\n씬 3\n민수: 다'
    assert R(S)['heads'] == ['씬 3'] and R(S)['alike'] == ['씬 2']
    r = R(S, {'says': ['씬 3']}); assert r['heads'] == [] and [i['text'] for i in r['items']] == ['가', '씬 2', '나', '씬 3', '다'] and r['alike'] == ['씬 2', '씬 3']
    r = R(S, {'heads': ['씬 2']}); assert r['heads'] == ['씬 2', '씬 3'] and [[i['text'], i['blk']] for i in r['items']] == [['가', 0], ['나', 1], ['다', 2]] and r['alike'] == []
    assert [i['text'] for i in R('# 1화\n가\n# 2화', {'says': ['# 2화']})['items']] == ['가', '# 2화']
    assert T('민수: 띄어 쓰지 않은 #해시태그\n#오늘') == [['띄어 쓰지 않은 #해시태그', '민수', 'say', 0], ['#오늘', '민수', 'say', 0]]   # '#오늘'은 제목이 아니에요
    # 27(3차): '[지문]'은 해설 상자
    assert T('[지문] 문이 열린다\n민수: 누구야?') == [['문이 열린다', '지문', 'nar', 0], ['누구야?', '민수', 'say', 0]] and T('지문: 비가 온다') == [['비가 온다', '지문', 'nar', 0]]

    # ---- 창: 2×2 컷 페이지 ----
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=한 컷'); page.wait_for_timeout(200)
    P(page, """(() => { const pg = %s; pg.w = 800; pg.h = 1280; pg.els = [[20, 20, 'c1'], [410, 20, 'c2'], [20, 660, 'c3'], [410, 660, 'c4']].map(([x, y, id]) => ({ id, type: 'panel', x, y, w: 370, h: 600, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }));
      __potato.store.commit('시험: 네 컷'); __potato.cut.pick(null); __potato.settings.set('cutScript', null); })()""" % PG); page.wait_for_timeout(150)
    open_dlg = lambda: (page.click('.vid-side >> text=대사 한꺼번에 넣기'), page.wait_for_selector('.dlg textarea[aria-label="대사들"]'))
    fill = lambda s: (page.fill('.dlg textarea', s), page.wait_for_timeout(350))
    lines = lambda: P(page, "[...document.querySelectorAll('.dlg .cs-line')].map(e => e.lastChild.textContent.slice(1))")   # 넣을 대사 목록의 대사 글 (이름 표시 뒤)
    rows = lambda label: page.locator('.dlg [role="list"][aria-label="%s"] .cs-head' % label).all_inner_texts()
    btn = lambda label, text, b: page.locator('.dlg [role="list"][aria-label="%s"] .cs-head' % label, has_text=text).locator('button', has_text=b)
    nb = P(page, ELS + ".length")

    # 검증자가 본 대본: '씬 3 다시 찍어 줘'가 빠지지 않고, 제목 줄은 '#'로 시작해도 줄마다 보이고 줄마다 고를 수 있어요
    open_dlg(); fill('# 1화\n강태오: 가자\n\n# 2화\n윤재혁: 촬영 준비됐어\n씬 3 다시 찍어 줘\n강태오: 좋아')
    assert lines() == ['가자', '촬영 준비됐어', '씬 3 다시 찍어 줘', '좋아'], lines()
    assert rows('제목·회차 줄') == ["'# 1화'\n대사로 넣기", "'# 2화'\n대사로 넣기"] and rows('제목처럼 보이는 대사 줄') == [], rows('제목·회차 줄')
    assert page.locator('.dlg .panel-note', has_text='제목·회차 줄 2개는 말풍선으로 넣지 않고').count() == 1
    btn('제목·회차 줄', '# 2화', '대사로 넣기').click(); page.wait_for_timeout(150)
    assert lines() == ['가자', '# 2화', '촬영 준비됐어', '씬 3 다시 찍어 줘', '좋아'] and rows('제목·회차 줄') == ["'# 1화'\n대사로 넣기"], lines()   # '# 2화'만 대사로
    assert rows('제목처럼 보이는 대사 줄') == ["'# 2화'\n제목으로 빼기"]
    # 창을 닫았다 열어도 줄마다 고른 것이 남아요
    page.keyboard.press('Escape'); page.wait_for_selector('.dlg-back', state='detached'); open_dlg(); page.wait_for_timeout(300)
    assert lines() == ['가자', '# 2화', '촬영 준비됐어', '씬 3 다시 찍어 줘', '좋아'], lines()
    btn('제목처럼 보이는 대사 줄', '# 2화', '제목으로 빼기').click(); page.wait_for_timeout(150)
    assert lines() == ['가자', '촬영 준비됐어', '씬 3 다시 찍어 줘', '좋아'] and len(rows('제목·회차 줄')) == 2
    page.click('.dlg-foot >> text=말풍선으로 넣기'); page.wait_for_selector('.toast >> text=말풍선 4개를')
    assert [b['text'] for b in P(page, ELS + ".slice(%d)" % nb)] == ['가자', '촬영 준비됐어', '씬 3 다시 찍어 줘', '좋아']
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+z'); page.wait_for_function(ELS + ".length === %d" % nb)

    # 앞 대사에 이어진 제목 같은 줄은 대사로 넣고 '제목으로 빼기'를 보여요. 누르면 그 줄은 제목이 되고 다음 컷
    open_dlg(); fill('강태오: 가\n씬 2\n윤재혁: 나\n씬 2\n지은:\n12화')
    assert lines() == ['가', '씬 2', '나', '씬 2', '12화'] and rows('제목처럼 보이는 대사 줄') == ["'씬 2' (2줄)\n제목으로 빼기", "'12화'\n제목으로 빼기"], (lines(), rows('제목처럼 보이는 대사 줄'))
    assert page.locator('.dlg .panel-note', has_text='제목처럼 보이지만 대사로 넣는 줄 3개').count() == 1
    btn('제목처럼 보이는 대사 줄', '씬 2', '제목으로 빼기').click(); page.wait_for_timeout(150)
    assert lines() == ['가', '나', '12화'] and rows('제목·회차 줄') == ["'씬 2' (2줄)\n대사로 넣기"] and page.locator('.dlg .el-list > div:not(.cs-line)').all_inner_texts() == ['1번 컷', '2번 컷', '3번 컷']
    btn('제목·회차 줄', '씬 2', '대사로 넣기').click(); page.wait_for_timeout(150); assert lines() == ['가', '씬 2', '나', '씬 2', '12화']

    # '#' 줄이 많으면 한 줄로 묶고, 그 밖의 제목 줄은 모두 따로 보여요
    fill('\n'.join('# %d화\n민수: 대사 %d\n\n씬 %d 체육관\n지은: 응 %d\n' % (i, i, i, i) for i in range(1, 6)))
    rs = rows('제목·회차 줄'); assert rs[0] == "'# 1화', '# 2화' 등 '#'로 시작하는 줄 5줄\n대사로 넣기" and rs[1:] == ["'씬 %d 체육관'\n대사로 넣기" % i for i in range(1, 6)], rs
    btn('제목·회차 줄', '#', '대사로 넣기').click(); page.wait_for_timeout(150)
    assert sum(1 for t in lines() if t.startswith('# ')) == 5 and len(rows('제목·회차 줄')) == 5 and rows('제목처럼 보이는 대사 줄')[0].startswith("'# 1화', '# 2화' 등 '#'로 시작하는 줄 5줄")
    # 모든 줄이 제목으로 읽혀도 고를 수 있어요
    fill('씬 3 끝'); assert page.locator('.dlg .cs-line').count() == 0 and rows('제목·회차 줄') == ["'씬 3 끝'\n대사로 넣기"]
    btn('제목·회차 줄', '씬 3 끝', '대사로 넣기').click(); page.wait_for_timeout(150); assert lines() == ['씬 3 끝']

    # ---- 27(3차): 같은 들여 쓴 이름이 두 번 나와도 '이름 아니에요'로 되돌려요 ----
    fill('민수: 오늘 할 일\n  준비물: 물\n민수: 그리고\n  준비물: 수건'); page.wait_for_selector('.dlg select[aria-label="준비물 말풍선 종류"]')
    page.locator('.dlg .cs-who', has_text='준비물').locator('button', has_text='이름 아니에요').click(); page.wait_for_selector('.dlg >> text=이름으로 읽기')
    assert lines() == ['오늘 할 일\n준비물: 물', '그리고\n준비물: 수건'], lines()
    # '[지문]'은 해설 상자 (꼬리 없음)
    fill('민수: 안녕\n[지문] 문이 열린다'); assert page.locator('.dlg .cs-line').all_inner_texts()[1].startswith('지문 · 해설')
    b = P(page, "(() => { const b = __potato.cut.scriptPreview('민수: 안녕\\n[지문] 문이 열린다').bubbles[1]; return [b.text, b.shape, b.tail]; })()"); assert b == ['문이 열린다', 'box', False], b
    page.click('.dlg-foot >> text=취소')
    assert not errs, errs
    br.close()
print('b18_cutc ok')
