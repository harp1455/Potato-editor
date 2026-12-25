# 베타 17 검수 고침 시험 (컷: 언어별 대사·번역 묶음): 10·11·22·29·63·85번
#  10 번역이 있는 글자를 한 글자씩 나누면 조각이 번역 칸을 함께 써서 원문이 바뀌던 것 (BANG → GANG)
#  11 원문을 고친 뒤 남은 옛 번역을 따로 세고, '번역이 없는 대사만' 다시 번역할 때 새 원문에서 옮겨요
#  22 번역으로 커진 말풍선이 컷 밖으로 나가거나 겹치면 그 컷 안에서 자리를 잡고, 언어마다 자리를 따로 기억하고, 내보내기 전에 알려요
#  29 다른 언어로 보며 손으로 쓴 번역은 '번역 지우기'로 지워지고, 빌려 보여 주는 원문을 AI로 다듬으면 원문을 고쳐요
#  63 컷의 가리기도 이미지 작업실처럼 K (선으로 자르기는 S)
#  85 언어를 '말'이 아니라 '언어'라고 불러요
import json, os, sys
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, *a: page.evaluate(js, *a)
PG = "__potato.state.project.pages[0]"; ELS = PG + ".els"; EL = lambda i: ELS + ".find(e => e.id === '%s')" % i
SIDE = '.vid-side select[aria-label="보는 언어"]'
def B(i, t, x, y, w=200, h=90, extra=''):
    return "{ id: '%s', type: 'bubble', shape: 'ellipse', x: %d, y: %d, w: %d, h: %d, text: '%s', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, auto: true, tail: true, tx: %d, ty: %d %s }" % (i, x, y, w, h, t, x + 60, y + h + 70, extra)
MOCK = """(() => { __potato.settings.set('apiKey', 'k'); window.__f0 = window.fetch; window.__sent = [];
  window.EN = { '오늘도 늦었네.': "You are late again today, and I have been waiting here for ages.", '...': 'Well... I guess so, but honestly I am not sure.', '그날 밤.': 'That night, only the two of them remained in the gym.' };
  window.fetch = async (u, o) => { if (!String(u).includes('generativelanguage')) return __f0(u, o); const b = JSON.parse(o.body), sys = b.systemInstruction.parts.map(p => p.text).join(' ');
    let text; if (/Give 3 different/.test(sys)) { __sent.push({ one: b.contents[0].parts[0].text }); text = JSON.stringify({ options: ['날씨 좋다', '좋은 날씨', '맑네'] }); }
    else { const L = JSON.parse(b.contents[0].parts.map(p => p.text || '').find(t => t.trim().startsWith('['))); __sent.push({ lines: L }); text = JSON.stringify(L.map(x => /English/.test(sys) ? (EN[x] || 'EN:' + x) : 'JA:' + x)); }
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }), { status: 200 }); }; })()"""

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    ctx = br.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
    ctx.route('https://**', lambda r: r.abort())
    page = ctx.new_page(); page.set_default_timeout(20000)
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.cut && __potato.cutx && __potato.store")
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=한 컷'); page.wait_for_timeout(300)
    P(page, MOCK)
    def setup(els):
        P(page, "(() => { const pg = %s; pg.w = 800; pg.h = 1280; pg.els = [%s]; __potato.store.commit('시험'); __potato.cut.pick(null); })()" % (PG, ','.join(els))); page.wait_for_timeout(120)
    toasts = lambda: P(page, "[...document.querySelectorAll('.toast')].map(t => t.innerText)")
    count = lambda L: P(page, "__potato.cutx.langs.langCount(__potato.state.project.pages, '%s')" % L)
    def translate(lang, only=False, wait='번역했어요'):
        P(page, "l => __potato.settings.set('tr', { lang: l, all: false, tone: '' })", lang)
        page.click('.vid-side >> text=대사 번역…'); page.wait_for_selector('.dlg[aria-label="대사 번역"]')
        if only: page.check('.dlg label:has-text("번역이 없는 대사만") input')
        P(page, "document.querySelectorAll('.toast').forEach(t => { t.dataset.old = 1; })"); page.click('.dlg-foot >> text=번역하기')
        page.wait_for_function("w => [...document.querySelectorAll('.toast:not([data-old])')].some(t => t.textContent.includes(w))", arg=wait); page.wait_for_timeout(150)

    # ---- 85: '말' 대신 '언어' ----
    setup([B('b1', '안녕?', 300, 200), "{ id: 'x1', type: 'bubble', shape: 'ellipse', x: 300, y: 600, w: 200, h: 90, text: '응', size: 28, tr: { ja: 'うん' } }"])
    assert page.locator('.cut-bar select[aria-label="보는 언어"]').count() == 1 and page.locator('.cut-bar .cut-lang .field-name').inner_text() == '언어'
    opts = page.locator(SIDE + ' option').all_inner_texts(); assert opts[0] == '원문 (처음 쓴 대사)' and opts[1] == '일본어 (1/2)', opts
    assert page.locator(SIDE + ' optgroup').get_attribute('label') == '다른 언어로 직접 쓰기' and page.locator('.vid-side >> text=보는 말').count() == 0
    page.click('.vid-side >> text=대사 번역…'); page.wait_for_selector('.dlg[aria-label="대사 번역"]')
    assert page.locator('.dlg select[aria-label="번역할 언어"]').count() == 1 and page.locator('.dlg >> text=어느 언어로').count() == 1; page.click('.dlg-foot >> text=취소')
    page.click('.vid-side >> text=언어별로 한꺼번에 내보내기…'); page.wait_for_selector('.dlg[aria-label="언어별로 한꺼번에 내보내기"]')
    assert page.locator('.dlg [role=group][aria-label="내보낼 언어"]').count() == 1 and '고른 언어마다' in page.locator('.dlg .dlg-text').first.inner_text()
    for c in page.locator('.dlg [role=group] input').all(): c.uncheck()
    page.click('.dlg-foot >> text=내보내기'); page.wait_for_selector('.toast >> text=내보낼 언어를 하나 이상 골라 주세요.'); page.click('.dlg-foot >> text=취소')
    print('85 ok')

    # ---- 63: 컷의 가리기는 K, 선으로 자르기는 S (이미지 작업실의 가리기 붓도 K) ----
    tips = P(page, "[...document.querySelectorAll('.tool')].map(b => b.title)")
    assert '가리기 (K)' in tips and '선으로 자르기 (S)' in tips and not any(t.endswith('(X)') for t in tips), tips
    on = lambda: P(page, "(document.querySelector('.tool[aria-pressed=\"true\"]') || {}).title || ''")
    page.locator('canvas.viewport').focus(); page.keyboard.press('k'); assert on() == '가리기 (K)', on()
    page.keyboard.press('s'); assert on() == '선으로 자르기 (S)', on()
    page.keyboard.press('x'); assert on() == '선으로 자르기 (S)', on()   # X는 이제 컷에서 도구를 바꾸지 않아요 (이미지 작업실의 X는 지우개)
    page.keyboard.press('Escape'); page.wait_for_timeout(80)
    # 위쪽 줄의 컷 나누기 메뉴와 사용법도 새 키로
    page.click('.cut-bar button:has-text("컷 나누기")'); page.wait_for_selector('.menu-item >> text=직선으로 자르기')
    assert 'S' in page.locator('.menu-item:has-text("직선으로 자르기")').inner_text(); page.keyboard.press('Escape')
    page.keyboard.press('F1'); page.wait_for_selector('.dlg input[aria-label="사용법에서 찾기"]'); page.fill('.dlg input[aria-label="사용법에서 찾기"]', '선으로 자르기'); page.wait_for_timeout(100)
    assert 'S 선으로 자르기, K 가리기' in page.locator('.help').inner_text(); page.keyboard.press('Escape'); page.wait_for_timeout(100)
    page.keyboard.press('Alt+1'); page.wait_for_timeout(300)
    tk = P(page, "[...document.querySelectorAll('.tool')].map(b => [b.dataset.tip || '', b.dataset.tipkey || ''])"); assert ['가리기 붓 (수동 흰칠)', 'K'] in tk, tk   # 이미지 작업실 가리기 붓도 K
    page.keyboard.press('Alt+2'); page.wait_for_timeout(300)
    print('63 ok')

    # ---- 10: 번역이 있는 글자를 한 글자씩 나누기 ----
    setup(["{ id: 't1', type: 'text', x: 100, y: 300, w: 400, h: 120, text: 'BANG', size: 80, color: '#111111', tr: { ja: 'バーン' } }", "{ id: 't2', type: 'text', x: 100, y: 700, w: 300, h: 100, text: 'POW', size: 60, color: '#111111' }"])
    P(page, "__potato.cut.pick('t1')"); P(page, "__potato.run('cut.splitText')"); page.wait_for_selector('.dlg >> text=일본어 대사가 따로 있어요')
    page.click('.dlg-foot >> text=취소'); page.wait_for_timeout(100); assert P(page, ELS + ".length") == 2 and P(page, EL('t1') + ".tr.ja") == 'バーン'   # 그만두면 그대로
    hn = P(page, "__potato.store.history.at")
    P(page, "__potato.run('cut.splitText')"); page.wait_for_selector('.dlg >> text=일본어 대사가 따로 있어요'); page.click('.dlg-foot >> text=나누기'); page.wait_for_timeout(150)
    ps = P(page, ELS + ".filter(e => e.gid)"); assert [p['text'] for p in ps] == ['B', 'A', 'N', 'G'] and all('tr' not in p and 'tv' not in p for p in ps), ps
    assert P(page, "(() => { const L = %s.filter(e => e.gid); return L.every((e, i) => L.every((o, j) => i === j || (e.tr === undefined || e.tr !== o.tr))); })()" % ELS)
    P(page, "__potato.cut.pick(null)"); P(page, "__potato.cut.setLang('ja')"); ja = P(page, ELS + ".filter(e => e.gid).map(e => [e.text, e.trf || 0])")
    assert ja == [['B', 1], ['A', 1], ['N', 1], ['G', 1]], ja   # 조각은 일본어 번역이 없어서 원문 글자를 빌려 보여요 (예전: 'バーン', 'A', 'N', 'G')
    P(page, "__potato.cut.setLang('src')"); assert P(page, ELS + ".filter(e => e.gid).map(e => e.text)") == ['B', 'A', 'N', 'G']   # 예전: 'GANG'
    page.locator('canvas.viewport').focus()
    for _ in range(3): page.keyboard.press('Control+z')
    page.wait_for_function("__potato.store.history.at === %d" % hn); t1 = P(page, EL('t1')); assert t1['text'] == 'BANG' and t1['tr'] == {'ja': 'バーン'}, t1   # 되돌리면 번역도 돌아와요
    P(page, "__potato.cut.pick('t2')"); P(page, "__potato.run('cut.splitText')"); page.wait_for_timeout(150)
    assert page.locator('.dlg').count() == 0 and P(page, ELS + ".filter(e => e.gid).map(e => e.text)") == ['P', 'O', 'W']   # 번역이 없으면 묻지 않고 나눠요
    print('10 ok')

    # ---- 11: 원문을 고친 뒤 남은 옛 번역 ----
    setup([B('a1', '오늘도 늦었네.', 300, 200), B('a2', '미안.', 300, 600)])
    translate('Japanese', wait='대사 2줄을 번역했어요'); assert P(page, EL('a1') + ".text") == 'JA:오늘도 늦었네.'
    P(page, "__potato.cut.setLang('src')"); P(page, "__potato.cut.pick('a1')"); page.wait_for_selector('.vid-side textarea[aria-label="대사"]')
    page.fill('.vid-side textarea[aria-label="대사"]', '오늘도 지각이네.'); page.keyboard.press('Tab'); page.wait_for_timeout(150)
    assert count('ja') == {'n': 1, 'all': 2, 'old': 1}, count('ja')
    assert '옛 대사 그대로' in page.locator('.vid-side .panel-note').first.inner_text()
    P(page, "__potato.cut.pick(null)"); page.wait_for_timeout(100)
    opts = page.locator(SIDE + ' option').all_inner_texts(); assert '일본어 (1/2 · 옛 번역 1)' in opts, opts
    page.click('.vid-side >> text=언어별로 한꺼번에 내보내기…'); page.wait_for_selector('.dlg[aria-label="언어별로 한꺼번에 내보내기"]')
    assert page.locator('.dlg >> text=일본어 · 번역 1 / 2 (원문이 바뀐 1개는 옛 번역으로 나가요)').count() == 1 and page.locator('.dlg .lang-crowd').count() == 0; page.click('.dlg-foot >> text=취소')
    P(page, "__potato.cut.setLang('ja')"); page.wait_for_timeout(100)
    P(page, "__potato.settings.set('tr', { lang: 'Japanese', all: false, tone: '' })"); page.click('.vid-side >> text=대사 번역…'); page.wait_for_selector('.dlg[aria-label="대사 번역"]')
    page.check('.dlg label:has-text("번역이 없는 대사만") input'); page.wait_for_timeout(100)
    assert page.locator('.dlg .set-note').inner_text() == '번역할 대사는 1줄이에요.' and page.locator('.dlg >> text=옛 대사 그대로인 것이 1개').count() == 1   # 예전: 0줄
    P(page, "document.querySelectorAll('.toast').forEach(t => { t.dataset.old = 1; })"); page.click('.dlg-foot >> text=번역하기')
    page.wait_for_function("[...document.querySelectorAll('.toast:not([data-old])')].some(t => t.textContent.includes('대사 1줄을 번역했어요'))")
    assert P(page, "__sent.at(-1).lines") == ['오늘도 지각이네.'], P(page, "__sent.at(-1)")   # 보이는 옛 번역이 아니라 새 원문에서 옮겨요
    assert P(page, EL('a1') + ".text") == 'JA:오늘도 지각이네.' and count('ja') == {'n': 2, 'all': 2, 'old': 0}
    print('11 ok')

    # ---- 29: 다른 언어로 직접 쓴 번역 지우기, 빌려 보여 주는 원문 다듬기 ----
    P(page, "__potato.cut.setLang('src')"); setup([B('b1', '안녕?', 300, 200)])
    page.select_option(SIDE, 'en'); page.wait_for_timeout(150); P(page, "__potato.cut.pick('b1')"); page.wait_for_selector('.vid-side >> text=아직 영어 번역이 없어서')
    page.fill('.vid-side textarea[aria-label="대사"]', 'Hello?'); page.keyboard.press('Tab'); page.wait_for_timeout(150)
    b = P(page, EL('b1')); assert b['text'] == 'Hello?' and 'trf' not in b and b['tv'] == 'en', b
    assert '영어 대사예요' in page.locator('.vid-side .cut-lang-note').inner_text() and count('en') == {'n': 1, 'all': 1, 'old': 0}
    P(page, "__potato.cut.pick(null)"); page.wait_for_timeout(100)
    page.click('.vid-side >> text=영어 번역 지우기'); page.click('.dlg-foot >> text=지우기'); page.wait_for_selector('.toast >> text=영어 번역을 지웠어요')   # 예전: '지울 영어 번역이 없어요.'
    b = P(page, EL('b1')); assert b['text'] == '안녕?' and b['trf'] == 1, b
    P(page, "__potato.cut.setLang('src')"); setup([B('c1', '오늘은 정말 날씨가 좋네요', 300, 200), B('c2', '응', 300, 600, extra=", tr: { ja: 'うん' }")])
    P(page, "__potato.cut.setLang('ja')"); P(page, "__potato.cut.pick('c1')"); page.wait_for_timeout(100)
    page.click('.vid-side >> text=AI로 번역·다듬기…'); page.click('.dlg button:has-text("더 짧게")'); page.wait_for_selector('.dlg .tx-opt'); page.click('.dlg .tx-opt >> nth=0'); page.wait_for_timeout(150)
    c1 = P(page, EL('c1')); assert c1['text'] == '날씨 좋다' and c1['trf'] == 1 and c1['tr']['src'] == '날씨 좋다', c1
    assert count('ja') == {'n': 1, 'all': 2, 'old': 0} and any('원문을 다듬었어요' in t for t in toasts()), (count('ja'), toasts())   # 예전: 한국어가 일본어 번역으로 (2/2)
    P(page, "__potato.cut.setLang('src')"); c1 = P(page, EL('c1')); assert c1['text'] == '날씨 좋다' and 'ja' not in (c1.get('tr') or {}), c1
    print('29 ok')

    # ---- 22: 번역으로 커진 말풍선의 자리 ----
    panel = "{ id: 'p1', type: 'panel', x: 32, y: 32, w: 360, h: 760, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }"
    setup([panel, B('a1', '오늘도 늦었네.', 50, 60, 200, 90), B('a2', '...', 230, 250, 120, 80), "{ id: 'n1', type: 'bubble', shape: 'box', x: 40, y: 600, w: 300, h: 90, text: '그날 밤.', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, auto: true, tail: false, tx: 190, ty: 700 }"])
    keys = ['x', 'y', 'w', 'h', 'tx', 'ty']; src0 = {i: P(page, EL(i)) for i in ['a1', 'a2', 'n1']}
    base = P(page, "[...__potato.cutx.langs.crowd(%s)]" % PG); assert base == [], base
    translate('English', wait='대사 3줄을 번역했어요')
    en = {i: P(page, EL(i)) for i in ['a1', 'a2', 'n1']}
    for i, e in en.items(): assert e['x'] >= 32 and e['y'] >= 32 and e['x'] + e['w'] <= 392 and e['y'] + e['h'] <= 792, (i, e)   # 컷 밖으로 나가지 않아요
    cr = [k for k in P(page, "[...__potato.cutx.langs.crowd(%s)]" % PG) if not k.startswith('tip:')]; assert en['a1']['w'] > src0['a1']['w'] and cr == [], cr   # 커졌지만 몸통끼리 겹치지 않아요 (꼬리는 아래 말풍선을 가리켜 닿을 수 있어 내보내기 창에서 알려요)
    P(page, "__potato.cut.setLang('src')")
    for i in src0: e = P(page, EL(i)); assert all(abs((e.get(k) or 0) - (src0[i].get(k) or 0)) < 0.01 for k in keys), (i, src0[i], e)   # 원문 자리는 그대로
    # 영어로 보며 말풍선만 옮기면 영어 자리만, 원문에서 옮기면 모든 언어가 따라와요
    P(page, "__potato.cut.setLang('en')"); P(page, "__potato.cut.pick('a1')"); page.locator('canvas.viewport').focus()
    for _ in range(3): page.keyboard.press('ArrowRight')
    page.wait_for_timeout(700); P(page, "__potato.cut.pick(null)"); P(page, "__potato.cut.setLang('src')"); assert abs(P(page, EL('a1') + ".x") - src0['a1']['x']) < 0.01
    P(page, "__potato.cut.setLang('en')"); assert abs(P(page, EL('a1') + ".x") - (en['a1']['x'] + 3)) < 0.01, (P(page, EL('a1')), en['a1'])
    P(page, "__potato.cut.setLang('src')"); P(page, "__potato.cut.pick('a1')"); page.locator('canvas.viewport').focus(); page.keyboard.press('ArrowDown'); page.keyboard.press('ArrowDown'); page.wait_for_timeout(700); P(page, "__potato.cut.pick(null)")
    P(page, "__potato.cut.setLang('en')"); a1 = P(page, EL('a1')); assert abs(a1['y'] - (en['a1']['y'] + 2)) < 0.01 and abs(a1['x'] - (en['a1']['x'] + 3)) < 0.01, a1
    # 마우스로 끌어 옮겨도 영어 자리만 바뀌어요
    box = page.locator('canvas.viewport').bounding_box(); V = lambda: P(page, "__potato.cut.view()"); SX = lambda x: box['x'] + V()['ox'] + x * V()['zoom']; SY = lambda y: box['y'] + V()['oy'] + y * V()['zoom']
    a2 = P(page, EL('a2')); cx, cy = a2['x'] + a2['w'] / 2, a2['y'] + a2['h'] / 2; page.mouse.move(SX(cx), SY(cy)); page.mouse.down(); page.mouse.move(SX(cx + 15), SY(cy + 40), steps=5); page.mouse.up(); page.wait_for_timeout(100)
    a2b = P(page, EL('a2')); assert a2b['y'] > a2['y'] + 20, (a2, a2b)
    P(page, "__potato.cut.pick(null)"); P(page, "__potato.cut.setLang('src')"); e = P(page, EL('a2')); assert abs(e['x'] - src0['a2']['x']) < 0.01 and abs(e['y'] - src0['a2']['y']) < 0.01, e
    P(page, "__potato.cut.setLang('en')"); e = P(page, EL('a2')); assert abs(e['x'] - a2b['x']) < 0.01 and abs(e['y'] - a2b['y']) < 0.01, (e, a2b)
    P(page, "__potato.cut.setLang('src')")
    # 컷 안에 다 들어가지 않으면 내보내기 창에서 미리 알려요
    P(page, "(() => { const pg = %s; pg.els.push({ id: 'p2', type: 'panel', x: 420, y: 32, w: 340, h: 200, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }, %s, %s); __potato.store.commit('시험: 좁은 컷'); })()" % (PG,
      B('d1', '응', 440, 50, 140, 80, ", tr: { en: 'Yes, of course I remember every single thing you said that night.' }"), B('d2', '왜?', 600, 50, 140, 80, ", tr: { en: 'Why are you staring at me like that all of a sudden, huh?' }")))
    page.click('.vid-side >> text=언어별로 한꺼번에 내보내기…'); page.wait_for_selector('.dlg[aria-label="언어별로 한꺼번에 내보내기"]')
    note = page.locator('.dlg .lang-crowd').inner_text(); assert '영어' in note and '곳' in note and '일본어' not in note, note
    page.click('.dlg-foot >> text=취소')
    R = P(page, "(async () => (await __potato.cut.langExportFiles(['src', 'en'])).files.map(f => f.name))()"); assert len(R) == 2 and R[0].startswith('원문/') and R[1].startswith('영어/'), R
    assert P(page, "__potato.cut.langView()") == 'src' and P(page, EL('d1') + ".text") == '응'   # 내보내도 작업은 그대로
    print('22 ok')

    assert not errs, errs
    print('b18_g5 ok')
    br.close()
