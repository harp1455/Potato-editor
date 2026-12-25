# 검수 beta.17 묶음 g4 시험: 대사 한꺼번에 넣기 (대본 읽기·컷 차례·빈 컷·150줄 넘는 대본·파일 넣기·꼬리 방향·닫아도 남는 대본·작은 화면·글자 대비)
# 검수 번호 12, 13, 26, 27, 28, 43, 48, 49, 50, 51, 70, 73, 90
import os, sys
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
P = lambda page, js, *a: page.evaluate(js, *a)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
PG = "__potato.state.project.pages[0]"; ELS = PG + ".els"
# 사용자가 실제로 받는 꼴의 대본 (검수 견본 '대본.txt'와 같아요)
SCRIPT = '# 1화\n강태오: 오늘도 늦었네.\n윤재혁: 미안, 차가 막혀서.\n(속마음) 윤재혁: 사실은 일부러 늦었는데.\n\n강태오: 운동이나 하자.\n윤재혁: 좋아. 오늘은 하체야.\n나레이션: 그날 밤, 체육관에는 둘만 남았다.\n강태오: ...\n윤재혁: 왜 그렇게 봐?\n'

def lum(c):
    v = [x / 255 for x in c[:3]]; v = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]
def ratio(a, b):
    la, lb = lum(a), lum(b); return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
RGB = "s => { const m = s.match(/[\\d.]+/g).map(Number); return m.slice(0, 3); }"
# 글자 색과 그 뒤에 보이는 바탕색 (투명하면 위로 올라가며 찾아요)
COLORS = """el => { const rgb = s => s.match(/[\\d.]+/g).map(Number); let b = el, bg = null;
  while (b) { const c = rgb(getComputedStyle(b).backgroundColor); if (c.length < 4 || c[3] > 0) { bg = c.slice(0, 3); break; } b = b.parentElement; }
  const cs = getComputedStyle(el); return { fg: rgb(cs.color).slice(0, 3), bg: bg || [255, 255, 255], size: parseFloat(cs.fontSize), op: +cs.opacity }; }"""

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1280, 'height': 720}).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.cut && __potato.cutx && __potato.store")
    T = lambda s, o=None: P(page, "([s, o]) => __potato.cutx.script.parseScript(s, o || {}).items.map(i => [i.text, i.name, i.kind, i.blk])", [s, o])

    # ---- 12·26: 받은 대본 꼴 그대로 ----
    R = P(page, "s => __potato.cutx.script.parseScript(s)", SCRIPT)
    got = [[i['text'], i['name'], i['kind'], i['blk']] for i in R['items']]
    assert got == [['오늘도 늦었네.', '강태오', 'say', 0], ['미안, 차가 막혀서.', '윤재혁', 'say', 0], ['사실은 일부러 늦었는데.', '윤재혁', 'think', 0],
                   ['운동이나 하자.', '강태오', 'say', 1], ['좋아. 오늘은 하체야.', '윤재혁', 'say', 1], ['그날 밤, 체육관에는 둘만 남았다.', '나레이션', 'nar', 1],
                   ['...', '강태오', 'say', 1], ['왜 그렇게 봐?', '윤재혁', 'say', 1]], got
    assert [s['name'] for s in R['speakers']] == ['강태오', '윤재혁', '나레이션'] and R['heads'] == ['# 1화'] and R['blocks'] == 2, R
    # 12: 생각 표시를 어디에 붙여도 생각 말풍선, 이름은 떼요 (앞 사람 말로 붙지 않아요)
    assert T('강태오: 가자\n(속마음) 윤재혁: 사실은') == [['가자', '강태오', 'say', 0], ['사실은', '윤재혁', 'think', 0]]
    assert T('윤재혁: (속마음) 사실은') == [['사실은', '윤재혁', 'think', 0]] and T('강태오 (속으로): 음') == [['음', '강태오', 'think', 0]]
    assert T('강태오: 가\n(생각) 이건 뭐지') == [['가', '강태오', 'say', 0], ['이건 뭐지', '강태오', 'think', 0]] and T('[속마음] 윤재혁: 응')[0][1:3] == ['윤재혁', 'think']
    assert T('(속마음) 윤재혁:\n사실은\n그래') == [['사실은', '윤재혁', 'think', 0], ['그래', '윤재혁', 'think', 0]]   # '윤재혁(속마음):'과 같아요
    # 지금 되는 꼴은 그대로: '이름: 대사', '이름(속마음): 대사', 나레이션, 통째로 괄호, 앞 괄호('(웃음)')는 보통 말
    assert T('민수: 안녕\n민수(속마음): 배고파\n나레이션: 비\nN: 밤\n민수: (사실은)\n(웃음) 그래?') == [['안녕', '민수', 'say', 0], ['배고파', '민수', 'think', 0], ['비', '나레이션', 'nar', 0], ['밤', 'N', 'nar', 0], ['사실은', '민수', 'think', 0], ['(웃음) 그래?', '민수', 'say', 0]]
    assert T('독백: 조용하다') == [['조용하다', '', 'think', 0]] and T('10:30 출발\n3: 셋') == [['10:30 출발', '', 'say', 0], ['3: 셋', '', 'say', 0]]
    # 13: AI가 쓴 꼴 (굵게·목록·번호)
    assert T('**강태오:** 오늘도 늦었네.\n**윤재혁**: 미안.') == [['오늘도 늦었네.', '강태오', 'say', 0], ['미안.', '윤재혁', 'say', 0]]
    R = P(page, "s => __potato.cutx.script.parseScript(s)", '1. 강태오: 가\n2. 윤재혁: 나\n3. 강태오: 다\n- 윤재혁: 라\n* 강태오: 마\n• 윤재혁: 바\n2) 강태오: 사')
    assert [s['name'] for s in R['speakers']] == ['강태오', '윤재혁'] and [i['text'] for i in R['items']] == ['가', '나', '다', '라', '마', '바', '사'], R
    assert T('- (속마음) 윤재혁: 응')[0][1:3] == ['윤재혁', 'think'] and T('- 10:30 출발') == [['- 10:30 출발', '', 'say', 0]]
    # 26: 제목·회차 줄은 말풍선이 아니라 다음 컷
    for head in ['# 1화', '1화', '제1화 만남', '1화. 만남', '<2화>', '[3화]', 'S#3', 'S#1. 체육관', '씬 1 체육관', 'EP.1', '## 장면', '* * *']:
        assert T(head + '\n민수: 안녕') == [['안녕', '민수', 'say', 0]], head
    assert T('강태오: a\n# 2화\n윤재혁: b') == [['a', '강태오', 'say', 0], ['b', '윤재혁', 'say', 1]] and T('2화 보자') == [['2화 보자', '', 'say', 0]]
    for head in ['(2화)', '[제3화 그날의 약속]', '1화 - 첫 만남', '제1화 이웃집 남자', 'S#1. 체육관 - 밤', 'Chapter 1']:
        assert T(head + '\n민수: 안녕') == [['안녕', '민수', 'say', 0]], head
    # 26(2차): 'N화'·'씬 N'이 들어 있어도 문장인 줄은 대사 그대로 (사라지거나 컷을 나누지 않아요)
    for line, kind in [('(1화에서 처음 만났을 때부터 좋아했어)', 'think'), ('(3화 때 그 녀석인가…)', 'think'), ('제 2화 같은 소리 하네', 'say'), ('장면 3 다시 찍자', 'say'), ('EP 3 보자', 'say'),
                       ('1화에서 봤잖아', 'say'), ('제2화에서 봤잖아', 'say'), ('씬 2 다시 가요', 'say'), ('제1화 끝났어?', 'say')]:
        R = P(page, "s => __potato.cutx.script.parseScript(s)", '민수: 가\n' + line + '\n지은: 나')
        got = [[i['text'], i['name'], i['kind'], i['blk']] for i in R['items']]
        assert got == [['가', '민수', 'say', 0], [line.strip('()'), '민수', kind, 0], ['나', '지은', 'say', 0]] and R['heads'] == [], (line, got, R['heads'])
    assert T('민수: 가\n  (2화 보고 와)\n지은: 나') == [['가\n(2화 보고 와)', '민수', 'say', 0], ['나', '지은', 'say', 0]]   # 들여 쓴 줄은 제목으로 보지 않아요
    assert T('# 1화\n민수: 가', {'titles': False}) == [['# 1화', '', 'say', 0], ['가', '민수', 'say', 0]]   # '대사로 넣기'를 누르면
    assert T('— 지은: 나\n– 민수: 가') == [['나', '지은', 'say', 0], ['가', '민수', 'say', 0]]   # 13: 긴 줄표 목록
    # 27: 대괄호 지문은 해설 상자, 다음 줄은 앞 사람 그대로. '[민수]' 다음 줄은 민수
    assert T('민수: 안녕\n[문이 열린다]\n쾅!\n누구지?') == [['안녕', '민수', 'say', 0], ['문이 열린다', '', 'nar', 0], ['쾅!', '민수', 'say', 0], ['누구지?', '민수', 'say', 0]]
    assert T('【쾅】') == [['쾅', '', 'nar', 0]] and T('[정적]\n민수: 응') == [['정적', '', 'nar', 0], ['응', '민수', 'say', 0]] and T('[민수]\n안녕') == [['안녕', '민수', 'say', 0]]
    # 27: 문장 속 쌍점은 '이름 아니에요'(plain)로 통째로 대사. 들여 쓴 줄도 이름이 있으면 새 말풍선
    assert T('민수: 안녕\n그러니까 결론은: 안 간다는 거야', {'plain': ['그러니까 결론은']}) == [['안녕', '민수', 'say', 0], ['그러니까 결론은: 안 간다는 거야', '민수', 'say', 0]]
    assert T('민수: 첫\n  지은: 둘') == [['첫', '민수', 'say', 0], ['둘', '지은', 'say', 0]] and T('민수: 응?\n   진짜로?') == [['응?\n진짜로?', '민수', 'say', 0]]
    # 27(2차): 들여 쓴 줄에서만 나온 한 낱말 이름도 '이름 아니에요'를 받을 수 있게 표시해요. 누르면(plain) 위 말풍선에 이어 붙어요
    R = P(page, "s => __potato.cutx.script.parseScript(s)", '민수: 오늘 할 일\n  준비물: 물, 수건')
    assert [(s['name'], s['ind']) for s in R['speakers']] == [('민수', False), ('준비물', True)], R['speakers']
    assert T('민수: 오늘 할 일\n  준비물: 물, 수건', {'plain': ['준비물']}) == [['오늘 할 일\n준비물: 물, 수건', '민수', 'say', 0]]
    R = P(page, "s => __potato.cutx.script.parseScript(s)", '민수: 첫\n  지은: 둘\n지은: 셋'); assert [s['ind'] for s in R['speakers']] == [False, False], R['speakers']

    # ---- 28: 컷 읽는 차례 ----
    RO = lambda b, d: P(page, "([b, d]) => __potato.cutx.script.readOrder(b, d)", [b, d])
    L2 = [{'x': 0, 'y': 0, 'w': 400, 'h': 300}, {'x': 0, 'y': 300, 'w': 400, 'h': 300}, {'x': 400, 'y': 0, 'w': 400, 'h': 600}]
    assert RO(L2, 'ltr') == [0, 1, 2] and RO(L2, 'rtl') == [2, 0, 1], (RO(L2, 'ltr'), RO(L2, 'rtl'))   # 왼쪽 두 컷 + 오른쪽 큰 컷
    BIG = [{'x': 0, 'y': 0, 'w': 400, 'h': 800}, {'x': 420, 'y': 0, 'w': 380, 'h': 390}, {'x': 420, 'y': 410, 'w': 380, 'h': 390}]
    assert RO(BIG, 'ltr') == [0, 1, 2] and RO(BIG, 'rtl') == [1, 2, 0]
    G4 = [{'x': 410, 'y': 20, 'w': 370, 'h': 600}, {'x': 20, 'y': 20, 'w': 370, 'h': 600}, {'x': 20, 'y': 660, 'w': 370, 'h': 600}, {'x': 410, 'y': 660, 'w': 370, 'h': 600}]
    assert RO(G4, 'ltr') == [1, 0, 2, 3] and RO(G4, 'rtl') == [0, 1, 3, 2]
    MIX = [{'x': 0, 'y': 0, 'w': 800, 'h': 300}, {'x': 0, 'y': 320, 'w': 260, 'h': 300}, {'x': 270, 'y': 320, 'w': 260, 'h': 300}, {'x': 540, 'y': 320, 'w': 260, 'h': 300}]
    assert RO(MIX, 'ltr') == [0, 1, 2, 3] and RO(MIX, 'rtl') == [0, 3, 2, 1]
    # 48: 빈 컷 없이 나누기 (덩어리 차례·경계는 그대로)
    A = lambda blks, n, even: P(page, "([b, n, e]) => __potato.cutx.script.assign(b.map(x => ({ blk: x })), n, true, e)", [blks, n, even])
    assert A([0, 0, 0, 1, 1, 1, 1, 1, 1], 4, False) == [0, 0, 0, 1, 1, 1, 1, 1, 1] and A([0, 0, 0, 1, 1, 1, 1, 1, 1], 4, True) == [0, 0, 1, 2, 2, 2, 3, 3, 3]
    assert A([0, 1], 4, True) == [0, 1] and A([0, 1, 2, 3, 4], 3, True) == [0, 1, 2, 2, 2]

    # ---- 창: 2×2 컷 페이지 (1280×720 화면) ----
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=한 컷'); page.wait_for_timeout(200)
    P(page, """(() => { const pg = %s; pg.w = 800; pg.h = 1280; pg.els = [[20, 20, 'c1'], [410, 20, 'c2'], [20, 660, 'c3'], [410, 660, 'c4']].map(([x, y, id]) => ({ id, type: 'panel', x, y, w: 370, h: 600, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }));
      __potato.store.commit('시험: 네 컷'); __potato.cut.pick(null); __potato.settings.set('cutScript', null); })()""" % PG); page.wait_for_timeout(150)
    open_dlg = lambda: (page.click('.vid-side >> text=대사 한꺼번에 넣기'), page.wait_for_selector('.dlg textarea[aria-label="대사들"]'))
    # 70(2차): 밝은 화면에서 고른 도구(.tool.on)의 그림도 짙은 금색 위 흰색이라 잘 보여요 (컷·이미지 작업실)
    P(page, "document.documentElement.dataset.theme = 'light'"); page.wait_for_timeout(400)   # 도구 단추의 색 바뀜(80ms)이 끝난 뒤에 재요
    c = page.locator('.tool.on').first.evaluate(COLORS); assert ratio(c['fg'], c['bg']) >= 4.5, ('cut', c)
    page.keyboard.press('Alt+1'); page.wait_for_selector('.tool.on'); page.wait_for_timeout(400)
    c = page.locator('.tool.on').first.evaluate(COLORS); assert ratio(c['fg'], c['bg']) >= 4.5, ('image', c)
    P(page, "document.documentElement.dataset.theme = ''"); page.keyboard.press('Alt+2'); page.wait_for_selector('.vid-side >> text=대사 한꺼번에 넣기')
    open_dlg(); page.fill('.dlg textarea', SCRIPT); page.wait_for_selector('.dlg >> text=2번 컷')
    # 90: 실제로 쓰는 컷 수. 48: 빈 컷 알림
    title = page.locator('.dlg h3.sec', has_text='미리 보기').inner_text()
    assert title == '미리 보기 · 대사 8개를 컷 2개에 넣어요 (이 페이지 컷 4개)', title
    notes = page.locator('.dlg .panel-note').all_inner_texts()
    assert any('컷 4개 가운데 2개에만' in n and '빈 컷 없이 나눠 넣기' in n for n in notes) and any('제목·회차 줄 1개는' in n for n in notes) and page.locator('.dlg .cs-head').all_inner_texts() == ["'# 1화'\n대사로 넣기"], notes
    lines = page.locator('.dlg .cs-line').all_inner_texts(); assert len(lines) == 8 and lines[2].startswith('윤재혁 · 생각') and '사실은 일부러' in lines[2] and '# 1화' not in ' '.join(lines), lines
    # 73: 1280×720에서도 미리 보기 그림과 목록이 창 안에 보여요 (대본 칸과 나란히)
    vis = P(page, """(() => { const body = document.querySelector('.dlg .dlg-body').getBoundingClientRect(), mm = document.querySelector('.dlg canvas[aria-label="놓일 자리 미리 보기"]').getBoundingClientRect(), li = document.querySelector('.dlg .el-list').getBoundingClientRect(), ta = document.querySelector('.dlg textarea').getBoundingClientRect();
      return { mm: mm.bottom <= body.bottom + 1 && mm.top >= body.top, li: li.top < body.bottom - 60, side: mm.left > ta.right, w: document.querySelector('.dlg').getBoundingClientRect().width }; })()""")
    assert vis['mm'] and vis['li'] and vis['side'] and vis['w'] > 900, vis
    shot(page, 'b18-script-1280')
    # 70: 미리 보기의 이름은 보통 글자색·12px 이상 (사람 색은 점으로만). 주의 글은 대비 4.5 이상
    for sel in ['.dlg .cs-line > span', '.dlg .cs-who > span']:
        for c in page.locator(sel).evaluate_all("els => els.map(%s)" % COLORS):
            assert c['size'] >= 12 and c['op'] == 1 and ratio(c['fg'], c['bg']) >= 4.5, (sel, c)
    assert page.locator('.dlg .cs-line > span > span[aria-hidden="true"]').count() == 8   # 색 점
    def warn_ok():
        for c in page.locator('.dlg .panel-note[style*="color"]').evaluate_all("els => els.map(%s)" % COLORS): assert ratio(c['fg'], c['bg']) >= 4.5, c
    warn_ok()
    P(page, "document.documentElement.dataset.theme = 'light'"); page.fill('.dlg textarea', SCRIPT + ' '); page.wait_for_timeout(350); warn_ok()
    for c in page.locator('.dlg .cs-line > span').evaluate_all("els => els.map(%s)" % COLORS): assert ratio(c['fg'], c['bg']) >= 4.5, c
    c = page.locator('.dlg-foot .btn.primary').evaluate(COLORS); assert ratio(c['fg'], c['bg']) >= 4.5, c   # 밝은 화면의 금색 주 단추
    P(page, "document.documentElement.dataset.theme = ''")
    # 70: MV 꾸미기 모음 묶음 숫자·종류 이름표 11px, 빈 묶음은 숫자만 흐리게
    mv = P(page, """(() => { const t = document.createElement('div'); t.className = 'mvk-dlg'; t.innerHTML = '<button class="mvk-tab none"><span>최근</span><small>0</small></button><div class="mvk-list mixed"><i class="mvk-kind">글자</i></div>'; document.body.append(t);
      const tab = t.querySelector('.mvk-tab'), r = { tab: +getComputedStyle(tab).opacity, num: parseFloat(getComputedStyle(tab.querySelector('small')).fontSize), kind: parseFloat(getComputedStyle(t.querySelector('.mvk-kind')).fontSize) }; t.remove(); return r; })()""")
    assert mv == {'tab': 1, 'num': 11, 'kind': 11}, mv
    # 48: '빈 컷 없이 나눠 넣기'를 켜면 네 컷 모두에
    page.locator('.dlg label.check', has_text='빈 컷 없이 나눠 넣기').locator('input').check(); page.wait_for_timeout(150)
    heads = page.locator('.dlg .el-list > div:not(.cs-line)').all_inner_texts(); assert heads == ['1번 컷', '2번 컷', '3번 컷', '4번 컷'], heads
    assert page.locator('.dlg h3.sec', has_text='미리 보기').inner_text() == '미리 보기 · 대사 8개를 컷 4개에 넣어요'
    # 51: 말하는 사람마다 꼬리 방향
    page.select_option('.dlg select[aria-label="강태오 꼬리 방향"]', 'dr'); page.select_option('.dlg select[aria-label="윤재혁 꼬리 방향"]', 'l'); page.wait_for_timeout(100)
    assert page.locator('.dlg select[aria-label="나레이션 꼬리 방향"]').count() == 0   # 해설 상자는 꼬리가 없어요
    nb = P(page, ELS + ".length"); page.click('.dlg-foot >> text=말풍선으로 넣기'); page.wait_for_selector('.toast >> text=컷 4개에 나눠')
    bs = P(page, ELS + ".slice(%d)" % nb); assert len(bs) == 8
    tae = [b for b in bs if b['text'] in ('오늘도 늦었네.', '운동이나 하자.', '...')]; yun = [b for b in bs if b['text'] in ('미안, 차가 막혀서.', '좋아. 오늘은 하체야.', '왜 그렇게 봐?')]
    assert len(tae) == 3 and all(b['tx'] > b['x'] + b['w'] * 0.75 and b['ty'] > b['y'] + b['h'] * 0.9 for b in tae), [(b['x'], b['y'], b['w'], b['h'], b['tx'], b['ty']) for b in tae]   # 오른쪽 아래
    assert len(yun) == 3 and all(b['tx'] < b['x'] and b['y'] < b['ty'] < b['y'] + b['h'] for b in yun), [(b['x'], b['y'], b['w'], b['h'], b['tx'], b['ty']) for b in yun]   # 왼쪽
    mem = P(page, "__potato.settings.get('cutScript')"); assert mem['who']['강태오']['tail'] == 'dr' and mem['who']['윤재혁']['tail'] == 'l' and mem['even'] is True, mem
    R = P(page, "(() => { const R = __potato.cut.scriptPreview('강태오: 가', { who: { '강태오': { st: 'def', tail: 'u' } } }); const b = R.bubbles[0]; return [b.ty < b.y, Math.abs(b.tx - (b.x + b.w / 2)) < 2]; })()"); assert R == [True, True], R
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+z'); page.wait_for_function(ELS + ".length === %d" % nb)
    # 27: 대괄호 지문은 이름 없는 해설 상자 (꼬리 없음), 다음 줄은 앞 사람 모양 그대로
    R = P(page, "(() => { const R = __potato.cut.scriptPreview('민수: 안녕\\n[문이 열린다]\\n누구야?'); return R.bubbles.map(b => [b.text, b.shape, b.tail]); })()")
    assert R[1] == ['문이 열린다', 'box', False] and R[0][1] == R[2][1] and R[0][2] is True, R
    P(page, "__potato.settings.set('cutScript', null)")

    # ---- 43: Esc·창 바깥으로 닫아도 적던 대본은 남아요 ----
    open_dlg(); assert page.locator('.dlg textarea').input_value() == ''   # 넣고 나면 비어요
    page.fill('.dlg textarea', '민수: 첫 줄\n지은: 둘째 줄'); page.keyboard.press('Escape'); page.wait_for_selector('.dlg-back', state='detached')
    page.wait_for_selector('.toast >> text=적던 대본은 남겨 뒀어요')
    open_dlg(); assert page.locator('.dlg textarea').input_value() == '민수: 첫 줄\n지은: 둘째 줄' and page.locator('.dlg >> text=지난번에 적던 대본을').count() == 1
    page.mouse.click(8, 400); page.wait_for_selector('.dlg-back', state='detached')
    open_dlg(); assert page.locator('.dlg textarea').input_value() == '민수: 첫 줄\n지은: 둘째 줄'
    page.click('.dlg >> text=비우기'); assert page.locator('.dlg textarea').input_value() == ''
    page.click('.dlg-foot >> text=취소'); open_dlg(); assert page.locator('.dlg textarea').input_value() == ''

    # ---- 50: 대본 파일(.txt) 끌어다 놓기·열기 (UTF-8, 옛 한글 EUC-KR) ----
    DROP = """([bytes, name]) => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(bytes)], name, { type: name.endsWith('.txt') ? 'text/plain' : 'image/png' })); const ta = document.querySelector('.dlg textarea');
      for (const t of ['dragenter', 'dragover', 'drop']) ta.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true })); }"""
    P(page, DROP, [list(SCRIPT.encode('utf-8')), '대본.txt']); page.wait_for_function("document.querySelector('.dlg textarea').value.startsWith('# 1화')")
    assert page.locator('.dlg textarea').input_value() == SCRIPT and page.locator('.dlg .cs-line').count() == 8
    P(page, DROP, [list('강태오: 옛 메모장\n윤재혁: 한글'.encode('cp949')), '옛대본.txt']); page.wait_for_function("document.querySelector('.dlg textarea').value === '강태오: 옛 메모장\\n윤재혁: 한글'")
    page.wait_for_selector('.toast >> text=되돌리기')   # 적던 것을 덮었으면 되돌리기
    P(page, DROP, [[137, 80, 78, 71], '그림.png']); page.wait_for_selector('.toast >> text=글자로 된 대본 파일')
    assert page.locator('.dlg textarea').input_value() == '강태오: 옛 메모장\n윤재혁: 한글' and P(page, ELS + ".length") == nb   # 페이지에는 아무것도 안 들어가요
    with page.expect_file_chooser() as fc: page.click('.dlg >> text=대본 파일 열기…')
    fc.value.set_files(files=[{'name': 'a.txt', 'mimeType': 'text/plain', 'buffer': '민수: 파일에서\n'.encode('utf-8')}]); page.wait_for_function("document.querySelector('.dlg textarea').value === '민수: 파일에서\\n'")

    # ---- 27(M56): '이름 아니에요'로 문장을 대사로 ----
    page.fill('.dlg textarea', '민수: 안녕\n그러니까 결론은: 안 간다는 거야'); page.wait_for_selector('.dlg button:has-text("이름 아니에요")')
    page.click('.dlg button:has-text("이름 아니에요")'); page.wait_for_selector('.dlg >> text=이름으로 읽기')
    lines = page.locator('.dlg .cs-line').all_inner_texts(); assert len(lines) == 2 and lines[1].startswith('민수') and '그러니까 결론은: 안 간다는 거야' in lines[1], lines
    assert page.locator('.dlg select[aria-label="그러니까 결론은 말풍선 종류"]').count() == 0
    page.click('.dlg >> text=이름으로 읽기'); page.wait_for_selector('.dlg select[aria-label="그러니까 결론은 말풍선 종류"]')
    # 27(2차): 들여 쓴 줄의 '준비물:'도 '이름 아니에요'로 위 말풍선에 붙이고, 창을 닫았다 열어도 그 고름이 남아요
    page.fill('.dlg textarea', '민수: 오늘 할 일\n  준비물: 물, 수건'); page.wait_for_selector('.dlg select[aria-label="준비물 말풍선 종류"]')
    page.click('.dlg button:has-text("이름 아니에요")'); page.wait_for_selector('.dlg >> text=이름으로 읽기')
    lines = page.locator('.dlg .cs-line').all_inner_texts(); assert len(lines) == 1 and '오늘 할 일\n준비물: 물, 수건' in lines[0], lines
    page.keyboard.press('Escape'); page.wait_for_selector('.dlg-back', state='detached'); open_dlg(); page.wait_for_selector('.dlg >> text=이름으로 읽기')
    assert page.locator('.dlg .cs-line').count() == 1 and page.locator('.dlg select[aria-label="준비물 말풍선 종류"]').count() == 0
    # 26(2차·3차): 제목 줄로 읽힌 줄은 그 줄의 '대사로 넣기'로 말풍선에 넣고, '제목으로 빼기'로 되돌려요
    page.fill('.dlg textarea', '# 1화\n민수: 가'); page.wait_for_selector('.dlg button:has-text("대사로 넣기")')
    page.click('.dlg button:has-text("대사로 넣기")'); page.wait_for_selector('.dlg button:has-text("제목으로 빼기")')
    lines = page.locator('.dlg .cs-line').all_inner_texts(); assert len(lines) == 2 and '# 1화' in lines[0], lines
    page.click('.dlg button:has-text("제목으로 빼기")'); page.wait_for_selector('.dlg button:has-text("대사로 넣기")'); assert page.locator('.dlg .cs-line').count() == 1
    # 50(2차): 창 둘레의 어두운 바탕에 끌어다 놓아도 대본이 들어가요
    P(page, """([bytes]) => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(bytes)], '바깥.txt', { type: 'text/plain' })); const b = document.querySelector('.dlg-back');
      for (const t of ['dragenter', 'dragover', 'drop']) b.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true })); }""", [list('지은: 바깥에서'.encode('utf-8'))])
    page.wait_for_function("document.querySelector('.dlg textarea').value === '지은: 바깥에서'")

    # ---- 49: 150줄이 넘으면 넣은 뒤 알림에 남은 줄 수, 이어서 넣기 ----
    big = '민수:\n' + '\n'.join('대사 %d번' % i for i in range(500))
    insert = lambda: page.click('.dlg-foot >> text=말풍선으로 넣기')
    undo = lambda: (page.locator('canvas.viewport').focus(), page.keyboard.press('Control+z'))
    page.fill('.dlg textarea', big); page.wait_for_selector('.dlg >> text=남은 350줄은 넣은 뒤에')
    insert(); page.locator('.toast', has_text='남은 350줄은 넣지 않았어요').first.wait_for(); assert P(page, ELS + ".length") == nb + 150
    # 넣은 것을 되돌리면 다음에 열 때 대본 전체가 다시 들어 있어요 (남은 줄만 있지 않아요)
    undo(); page.wait_for_function(ELS + ".length === %d" % nb); open_dlg()
    assert page.locator('.dlg textarea').input_value() == big and page.locator('.dlg >> text=대본 전체를 다시 넣어 두었어요').count() == 1
    insert(); t = page.locator('.toast', has_text="'남은 줄 이어서 넣기'를 누르면 다음 페이지에서").last; t.wait_for(); assert P(page, ELS + ".length") == nb + 150
    # 단추: 다음 페이지가 없으면 같은 컷 모양(그림 없이)으로 만들어 그 페이지에서 창을 열어요
    t.locator('button', has_text='남은 줄 이어서 넣기').click(); page.wait_for_selector('.dlg textarea[aria-label="대사들"]')
    pgs = P(page, "__potato.state.project.pages.map(p => ({ id: p.id, n: p.els.length, ps: p.els.filter(e => e.type === 'panel').map(e => [e.x, e.y, e.w, e.h, e.mediaId]) }))")
    act = P(page, "__potato.state.project.activePage")
    assert len(pgs) == 2 and act == pgs[1]['id'] and pgs[1]['n'] == 4 and pgs[1]['ps'] == [[20, 20, 370, 600, None], [410, 20, 370, 600, None], [20, 660, 370, 600, None], [410, 660, 370, 600, None]], (pgs, act)
    v = page.locator('.dlg textarea').input_value(); assert v.startswith('민수:\n대사 150번\n') and v.endswith('대사 499번') and v.count('\n') == 350, v[:60]
    assert page.locator('.dlg >> text=지난번에 넣지 못한 남은 대사 350줄이에요').count() == 1 and page.locator('.dlg >> text=앞부분 대사').count() == 0
    assert page.locator('.dlg select[aria-label="민수 말풍선 종류"]').count() == 1   # 이어 넣어도 같은 사람
    insert(); page.locator('.toast', has_text='남은 200줄은 넣지 않았어요').last.wait_for()
    assert P(page, "__potato.state.project.pages[1].els.length") == 154 and P(page, ELS + ".length") == nb + 150
    # 앞부분이 든 페이지에서 다시 열면 겹친다고 알려요. 창이 열린 채 알림 단추를 눌러도 창 하나가 다음 페이지로 옮겨 가요 (새 페이지)
    P(page, "__potato.cut.pick(null); [...document.querySelectorAll('.toast')].filter(t => !t.textContent.includes('남은 200줄')).forEach(t => t.remove())")
    open_dlg(); page.wait_for_selector('.dlg >> text=이 페이지에는 앞부분 대사 150개가 이미 들어 있어요')
    page.locator('.toast', has_text='남은 200줄').last.locator('button', has_text='남은 줄 이어서 넣기').click()
    page.wait_for_function("__potato.state.project.pages.length === 3 && __potato.state.project.activePage === __potato.state.project.pages[2].id")
    page.wait_for_selector('.dlg textarea[aria-label="대사들"]'); assert page.locator('.dlg-back').count() == 1
    v = page.locator('.dlg textarea').input_value(); assert v.startswith('민수:\n대사 300번\n') and v.count('\n') == 200 and page.locator('.dlg >> text=앞부분 대사').count() == 0, v[:60]
    page.click('.dlg-foot >> text=취소')
    # 창 안의 '다음 페이지에서 넣기': 다음 페이지가 이미 있으면 그 페이지로 (새로 만들지 않아요)
    P(page, "(() => { __potato.state.project.activePage = __potato.state.project.pages[1].id; __potato.store.emit(); __potato.cut.pick(null); document.querySelectorAll('.toast').forEach(t => t.remove()); })()"); page.wait_for_timeout(150)
    open_dlg(); page.wait_for_selector('.dlg >> text=이 페이지에는 앞부분 대사 150개가 이미 들어 있어요')
    page.click('.dlg button:has-text("다음 페이지에서 넣기")'); page.wait_for_function("__potato.state.project.activePage === __potato.state.project.pages[2].id")
    page.wait_for_selector('.dlg textarea[aria-label="대사들"]'); assert page.locator('.dlg-back').count() == 1 and P(page, "__potato.state.project.pages.length") == 3
    assert page.locator('.dlg textarea').input_value().startswith('민수:\n대사 300번\n')
    page.click('.dlg-foot >> text=취소')

    # ---- 1280×720보다 낮은 창은 대본 칸을 줄여요 ----
    page.set_viewport_size({'width': 1000, 'height': 700}); P(page, "__potato.run('cut.script')"); page.wait_for_selector('.dlg textarea[aria-label="대사들"]'); assert page.locator('.dlg textarea').get_attribute('rows') == '6'; page.keyboard.press('Escape')
    assert not errs, errs
    br.close()
print('b18_cutscript ok')
