# 컷 작업실 시험: 대사 한꺼번에 넣기 (이름 떼기·말하는 사람마다 말풍선·컷마다 나눠 넣기·미리 보기·되돌리기 한 번)
#                와 말마다 대사 보관 (번역해도 원문이 남고, 보는 말 바꾸기·고치기·언어별로 한꺼번에 내보내기·저장·백업·되돌리기)
import json, os, sys, zipfile
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
P = lambda page, js, *a: page.evaluate(js, *a)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
PG = "__potato.state.project.pages[0]"; ELS = PG + ".els"; EL = lambda i: ELS + ".find(e => e.id === '%s')" % i
HN = "__potato.store.history.at"   # 지금 기록 자리 (되돌리면 뒤로 가요)
W = lambda page, js: page.wait_for_function(js, timeout=5000)   # 되돌리기는 조금 뒤에 돼요
SCRIPT = '민수: 안녕?\n지은 : 오랜만이야.\n\n[민수] 잘 지냈어?\nN: 그날 밤.\n---\n지은：(뭐라고 하지…)\n민수: 응?\n   진짜로?\n---\n그냥 혼잣말.'
with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.cut && __potato.cutx && __potato.store && __potato.backup")

    # ---- 1) 대본 읽기 (화면 없이) ----
    R = P(page, "s => __potato.cutx.script.parseScript(s)", SCRIPT)
    assert [i['text'] for i in R['items']] == ['안녕?', '오랜만이야.', '잘 지냈어?', '그날 밤.', '뭐라고 하지…', '응?\n진짜로?', '그냥 혼잣말.'], R['items']   # 이름은 떼고, 들여 쓴 줄은 앞 말풍선에 이어요
    assert [i['name'] for i in R['items']] == ['민수', '지은', '민수', 'N', '지은', '민수', '민수'] and [i['kind'] for i in R['items']] == ['say', 'say', 'say', 'nar', 'think', 'say', 'say'], R['items']
    assert [i['blk'] for i in R['items']] == [0, 0, 1, 1, 2, 2, 3] and R['cut'] and R['blocks'] == 4, R   # 빈 줄·'---'은 다음 컷
    assert [(s['name'], s['n'], s['nar']) for s in R['speakers']] == [('민수', 4, False), ('지은', 2, False), ('N', 1, True)], R['speakers']
    T = lambda s, o=None: P(page, "([s, o]) => __potato.cutx.script.parseScript(s, o || {}).items.map(i => [i.text, i.name, i.kind, i.blk])", [s, o])
    assert T('A: 안녕\nB: 응') == [['안녕', 'A', 'say', 0], ['응', 'B', 'say', 0]]
    assert T('10:30 출발\nhttp://x.com 봐\n3: 셋') == [['10:30 출발', '', 'say', 0], ['http://x.com 봐', '', 'say', 0], ['3: 셋', '', 'say', 0]]   # 시각·주소·숫자는 이름이 아니에요
    assert T('민수: 안녕', {'names': False}) == [['민수: 안녕', '', 'say', 0]]   # 이름 읽기를 끄면 줄 전체가 대사
    assert T('민수: "안녕"\n민수(속마음): 배고파\n독백: 조용하다') == [['안녕', '민수', 'say', 0], ['배고파', '민수', 'think', 0], ['조용하다', '', 'think', 0]]
    assert T('민수:\n안녕\n잘 가') == [['안녕', '민수', 'say', 0], ['잘 가', '민수', 'say', 0]]   # 이름만 있는 줄은 다음 줄부터 그 사람
    assert T('\n\n---\n안녕') == [['안녕', '', 'say', 0]] and T('안녕\n\n\n\n잘 가')[1][3] == 1 and T('안녕\n\n---\n잘 가')[1][3] == 1 and T('안녕\n---\n---\n잘 가')[1][3] == 2
    assert T('내레이션: 아침.\n비가 왔다.') == [['아침.', '내레이션', 'nar', 0], ['비가 왔다.', '내레이션', 'nar', 0]] and T('(웃음) 그래?')[0][2] == 'say' and T('（한숨）')[0][:3] == ['한숨', '', 'think']   # 이름 없는 줄은 앞 사람 것. 통째로 괄호일 때만 생각
    RO = lambda b, d: P(page, "([b, d]) => __potato.cutx.script.readOrder(b, d)", [b, d])
    G4 = [{'x': 410, 'y': 20, 'w': 370, 'h': 600}, {'x': 20, 'y': 20, 'w': 370, 'h': 600}, {'x': 20, 'y': 660, 'w': 370, 'h': 600}, {'x': 410, 'y': 660, 'w': 370, 'h': 600}]
    assert RO(G4, 'ltr') == [1, 0, 2, 3] and RO(G4, 'rtl') == [0, 1, 3, 2]
    BIG = [{'x': 0, 'y': 0, 'w': 400, 'h': 800}, {'x': 420, 'y': 0, 'w': 380, 'h': 390}, {'x': 420, 'y': 410, 'w': 380, 'h': 390}]
    assert RO(BIG, 'ltr') == [0, 1, 2] and RO(BIG, 'rtl') == [1, 2, 0]   # 왼쪽 큰 컷 + 오른쪽 두 컷
    assert P(page, "__potato.cutx.script.assign([1, 2, 3, 4, 5, 6].map(() => ({ blk: 0 })), 3, false)") == [0, 0, 1, 1, 2, 2]

    # ---- 2) 창에서 넣기: 2×2 컷 페이지, 미리 보기, 말하는 사람마다 모양, 한 번에 되돌리기 ----
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=한 컷'); page.wait_for_timeout(200)
    P(page, """(() => { const pg = %s; pg.w = 800; pg.h = 1280; pg.els = [[20, 20, 'c1'], [410, 20, 'c2'], [20, 660, 'c3'], [410, 660, 'c4']].map(([x, y, id]) => ({ id, type: 'panel', x, y, w: 370, h: 600, mediaId: null, ix: 0, iy: 0, is: 1, bw: 4, bc: '#111111' }));
      __potato.store.commit('시험: 네 컷'); __potato.cut.pick(null); })()""" % PG); page.wait_for_timeout(150)
    page.click('.vid-side >> text=대사 한꺼번에 넣기'); page.fill('.dlg textarea', SCRIPT); page.wait_for_selector('.dlg >> text=4번 컷')
    heads = page.locator('.dlg .el-list > div:not(.cs-line)').all_inner_texts(); assert heads == ['1번 컷', '2번 컷', '3번 컷', '4번 컷'], heads
    lines = page.locator('.dlg .cs-line').all_inner_texts(); assert len(lines) == 7 and lines[0].startswith('민수') and '안녕?' in lines[0] and '해설' in lines[3] and '생각' in lines[4], lines
    SS = lambda n: '.dlg select[aria-label="%s 말풍선 종류"]' % n
    assert [page.locator(SS(n)).input_value() for n in ['민수', '지은', 'N']] == ['def', 'p2', 'p10']   # 첫 사람은 기본, 둘째는 다른 모양, 해설은 네모 상자
    page.select_option(SS('지은'), 'p1'); page.locator('.dlg input[aria-label="민수 글자색"]').evaluate("(el) => { el.value = '#d0307c'; el.dispatchEvent(new Event('change', { bubbles: true })); }")
    page.wait_for_timeout(100); assert page.locator(SS('지은')).input_value() == 'p1' and page.locator('.dlg canvas[aria-label="놓일 자리 미리 보기"]').count() == 1
    shot(page, '140-script-preview'); hn = P(page, HN); nb = P(page, ELS + ".length")
    page.click('.dlg-foot >> text=말풍선으로 넣기'); page.wait_for_selector('.toast >> text=컷 4개에 나눠')
    bs = P(page, ELS + ".slice(%d)" % nb); ps = P(page, ELS + ".filter(e => e.type === 'panel')")
    assert len(bs) == 7 and all(b['type'] == 'bubble' for b in bs) and P(page, HN) == hn + 1, (len(bs), P(page, HN) - hn)   # 기록 하나
    assert [b['text'] for b in bs] == ['안녕?', '오랜만이야.', '잘 지냈어?', '그날 밤.', '뭐라고 하지…', '응?\n진짜로?', '그냥 혼잣말.']
    want = ['c1', 'c1', 'c2', 'c2', 'c3', 'c3', 'c4']; pan = {p['id']: p for p in ps}
    inside = lambda b, p: b['x'] >= p['x'] - 0.5 and b['y'] >= p['y'] - 0.5 and b['x'] + b['w'] <= p['x'] + p['w'] + 0.5 and b['y'] + b['h'] <= p['y'] + p['h'] + 0.5
    assert all(inside(b, pan[c]) for b, c in zip(bs, want)), [(b['x'], b['y'], b['w'], b['h']) for b in bs]   # 읽는 차례대로 컷 안에
    hit = lambda a, b: a['x'] < b['x'] + b['w'] and b['x'] < a['x'] + a['w'] and a['y'] < b['y'] + b['h'] and b['y'] < a['y'] + a['h']
    for c in set(want):
        mine = [b for b, w in zip(bs, want) if w == c]
        assert not any(hit(a, b) for i, a in enumerate(mine) for b in mine[i + 1:]), (c, mine)   # 한 컷 안에서 겹치지 않아요
        assert all(mine[i]['y'] < mine[i + 1]['y'] for i in range(len(mine) - 1)), c   # 위에서 아래로
    assert bs[0]['x'] < bs[1]['x'] and bs[0]['color'] == '#d0307c' and bs[1]['shape'] == 'poly'   # 민수 왼쪽·고른 글자색, 지은 오른쪽·각진 대사
    assert bs[3]['shape'] == 'box' and bs[3]['tail'] is False and bs[4]['shape'] == 'cloud' and bs[4]['tailKind'] == 'dots'   # 해설은 상자, 괄호는 생각 말풍선
    assert all(b['auto'] and b['size'] > 0 for b in bs) and len(set(b['id'] for b in bs)) == 7
    mem = P(page, "__potato.settings.get('cutScript')"); assert mem['who']['지은']['st'] == 'p1' and mem['who']['민수']['color'] == '#d0307c' and mem['dir'] == 'ltr', mem
    shot(page, '141-script-placed'); page.keyboard.press('Escape'); page.locator('canvas.viewport').focus(); page.keyboard.press('Control+z')
    W(page, ELS + ".length === %d" % nb); assert P(page, HN) == hn   # 되돌리기 한 번에 모두 빠져요
    # 다시 열면 고른 모양을 기억해요. 일본 만화처럼 오른쪽부터 읽으면 첫 대사는 오른쪽 위 컷
    page.click('.vid-side >> text=대사 한꺼번에 넣기'); page.fill('.dlg textarea', '지은: 응\n민수: 왜'); page.wait_for_selector(SS('지은'))
    assert page.locator(SS('지은')).input_value() == 'p1'; page.select_option('.dlg select[aria-label="읽는 차례"]', 'rtl'); page.wait_for_timeout(350)
    assert page.locator('.dlg .el-list > div:not(.cs-line)').all_inner_texts() == ['1번 컷', '3번 컷'], page.locator('.dlg .el-list > div:not(.cs-line)').all_inner_texts()
    page.click('.dlg-foot >> text=취소')
    R = P(page, "(() => { const R = __potato.cut.scriptPreview('가\\n나', { dir: 'rtl' }); return { ids: R.where.map(j => R.panels[j].el.id), n: R.bubbles.length }; })()"); assert R == {'ids': ['c2', 'c4'], 'n': 2}, R
    R = P(page, "(() => { const R = __potato.cut.scriptPreview('가\\n나\\n다\\n라\\n마\\n바\\n사\\n아'); return R.where; })()"); assert R == [0, 0, 1, 1, 2, 2, 3, 3], R   # 나누기가 없으면 고르게
    R = P(page, "__potato.cut.scriptPreview('가\\n\\n나\\n\\n다\\n\\n라\\n\\n마\\n\\n바')"); assert R['where'] == [0, 1, 2, 3, 3, 3] and any('남는 덩어리는 마지막 컷' in w for w in R['warn']), R['warn']
    R = P(page, "(() => { const R = __potato.cut.scriptPreview(Array.from({ length: 24 }, (_, i) => '아주 긴 대사를 많이 넣어 봐요 ' + i).join('\\n')); return { warn: R.warn, size: R.bubbles.map(b => b.size) }; })()")
    assert any('글자를 조금 줄였어요' in w or '넘쳐요' in w for w in R['warn']), R   # 많으면 글자를 줄이고, 그래도 안 되면 알려요
    assert P(page, ELS + ".length") == nb   # 미리 보기는 페이지를 바꾸지 않아요

    # ---- 3) 말마다 대사: 번역해도 원문은 그대로 ----
    P(page, """(() => { const pg = %s; pg.els = [{ id: 'p1', type: 'panel', x: 0, y: 0, w: 800, h: 1280, mediaId: null, ix: 0, iy: 0, is: 1, bw: 0 },
      { id: 'b1', type: 'bubble', shape: 'ellipse', x: 300, y: 200, w: 240, h: 150, text: '안녕?', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, auto: true, tail: true, tx: 380, ty: 420 },
      { id: 't1', type: 'text', x: 100, y: 900, w: 240, h: 80, text: 'BANG', size: 40, color: '#111111' }]; __potato.store.commit('시험: 대사'); __potato.cut.pick(null);
      __potato.settings.set('apiKey', 'k'); window.__f0 = window.fetch; window.__sent = [];
      window.fetch = async (u, o) => { if (!String(u).includes('generativelanguage')) return __f0(u, o); const b = JSON.parse(o.body), im = b.contents[0].parts.find(p => p.inlineData), sys = b.systemInstruction.parts.map(p => p.text).join(' ');
        const pre = /Japanese/.test(sys) ? 'JA:' : /English/.test(sys) ? 'EN:' : /Korean/.test(sys) ? 'KO:' : 'P:';
        let text; if (/Give 3 different/.test(sys)) { __sent.push({ one: b.contents[0].parts[0].text, sys }); text = JSON.stringify({ options: [pre + '하나', pre + '둘', pre + '셋'] }); } else if (im) { __sent.push({ img: true, sys }); text = JSON.stringify([{ box: [100, 100, 200, 400], text: 'こんにちは', translation: pre + '그림' }]); }
        else { const t = b.contents[0].parts.map(p => p.text || '').find(t => t.trim().startsWith('[')).split('\\nOther lines')[0], L = JSON.parse(t); __sent.push({ lines: L, sys }); text = JSON.stringify(L.map(x => pre + x)); }
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }), { status: 200 }); }; })()""" % PG)
    page.wait_for_timeout(150); TOP = '.cut-bar select[aria-label="보는 언어"]'; SIDE = '.vid-side select[aria-label="보는 언어"]'   # 검수 85: 언어는 '언어'라고 불러요
    assert page.locator(TOP).count() == 0 and P(page, "__potato.cut.langView()") == 'src'   # 번역이 없는 작업은 위쪽 줄이 예전 그대로
    b0 = P(page, EL('b1'))
    def translate(lang, img=False, only=None, wait='번역했어요'):
        P(page, "l => __potato.settings.set('tr', { lang: l, all: false, tone: '' })", lang)
        page.click('.vid-side >> text=대사 번역…'); page.wait_for_selector('.dlg[aria-label="대사 번역"]')
        if img: page.check('.dlg label:has-text("그림 속에 그려진 글자도") input')
        if only: page.check('.dlg label:has-text("번역이 없는 대사만") input')
        P(page, "document.querySelectorAll('.toast').forEach(t => { t.dataset.old = 1; })"); page.click('.dlg-foot >> text=번역하기')
        page.wait_for_function("w => [...document.querySelectorAll('.toast:not([data-old])')].some(t => t.textContent.includes(w))", arg=wait); page.wait_for_timeout(150)
        return [t for t in P(page, "[...document.querySelectorAll('.toast:not([data-old])')].map(t => t.textContent)") if wait in t][-1]
    # 다듬기만은 예전처럼 그 자리에서 바꿔요 (말 칸을 만들지 않아요). 그림 속 글자 칸도 안 보여요
    P(page, "__potato.settings.set('tr', { lang: 'polish' })"); page.click('.vid-side >> text=대사 번역…'); page.wait_for_selector('.dlg[aria-label="대사 번역"]')
    assert page.locator('.dlg label:has-text("그림 속에 그려진 글자도")').count() == 0 and page.locator('.dlg label:has-text("번역이 없는 대사만")').count() == 0
    page.click('.dlg-foot >> text=번역하기'); page.wait_for_function(EL('b1') + ".text === 'P:안녕?'")
    b = P(page, EL('b1')); assert 'tv' not in b and 'tr' not in b and P(page, "__potato.cut.langView()") == 'src' and page.locator(TOP).count() == 0, b
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+z'); W(page, EL('b1') + ".text === '안녕?'")
    hn = P(page, HN); t = translate('Japanese', wait='대사 2줄을 번역했어요')
    assert '지금 일본어로 보고 있어요' in t and P(page, HN) == hn + 1, t
    b = P(page, EL('b1')); assert b['text'] == 'JA:안녕?' and b['tv'] == 'ja' and b['tr'] == {'src': '안녕?'} and P(page, EL('t1') + ".text") == 'JA:BANG' and P(page, "__potato.cut.langView()") == 'ja', b
    assert P(page, PG + ".lv") == 'ja' and page.locator(TOP).input_value() == 'ja'; shot(page, '142-lang-ja')
    # 보는 말 바꾸기: 원문이 그대로 돌아오고, 자리(가운데)도 그대로. 되돌리기·다시 하기로 오가요
    page.select_option(TOP, 'src'); b = P(page, EL('b1'))
    assert b['text'] == '안녕?' and 'tv' not in b and b['tr'] == {'ja': 'JA:안녕?'} and P(page, EL('t1') + ".text") == 'BANG' and P(page, HN) == hn + 2, b
    assert abs(b['x'] + b['w'] / 2 - (b0['x'] + b0['w'] / 2)) < 0.01 and abs(b['y'] + b['h'] / 2 - (b0['y'] + b0['h'] / 2)) < 0.01 and (b['w'], b['h']) == (b0['w'], b0['h']) and (b['tx'], b['ty']) == (b0['tx'], b0['ty']), (b0, b)
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+z'); W(page, EL('b1') + ".text === 'JA:안녕?' && __potato.cut.langView() === 'ja'")
    page.keyboard.press('Control+Shift+z'); W(page, EL('b1') + ".text === '안녕?' && __potato.cut.langView() === 'src'")
    for _ in range(6): P(page, "__potato.cut.setLang('ja')"); P(page, "__potato.cut.setLang('src')")
    b = P(page, EL('b1')); assert abs(b['x'] - b0['x']) < 0.01 and abs(b['y'] - b0['y']) < 0.01 and b['w'] == b0['w'] and b['h'] == b0['h'], (b0, b)   # 여러 번 오가도 밀리지 않아요
    # 일본어로 보면서 고치면 일본어 대사만 바뀌어요
    page.select_option(SIDE, 'ja'); P(page, "__potato.cut.pick('b1')"); page.wait_for_selector('.vid-side >> text=원문: 안녕?')
    page.fill('.vid-side textarea[aria-label="대사"]', 'JA고침'); page.keyboard.press('Tab'); page.wait_for_timeout(100)
    P(page, "__potato.cut.pick(null)"); page.select_option(SIDE, 'src'); assert P(page, EL('b1') + ".text") == '안녕?' and P(page, EL('b1') + ".tr.ja") == 'JA고침'
    page.select_option(SIDE, 'ja'); assert P(page, EL('b1') + ".text") == 'JA고침'
    # 번역이 없는 대사는 원문을 빌려 보여 주고, 그 자리에서 고치면 그 말 번역이 돼요
    P(page, "(() => { %s.push({ id: 'b2', type: 'bubble', shape: 'ellipse', x: 300, y: 600, w: 240, h: 150, text: '새 대사', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3 }); __potato.store.commit('시험'); })()" % ELS)
    P(page, "__potato.cut.setLang('src')"); P(page, "__potato.cut.setLang('ja')"); b2 = P(page, EL('b2')); assert b2['text'] == '새 대사' and b2['trf'] == 1 and b2['tv'] == 'ja', b2
    P(page, "__potato.cut.pick('b2')"); page.wait_for_selector('.vid-side >> text=아직 일본어 번역이 없어서'); P(page, "__potato.cut.pick(null)"); page.wait_for_timeout(80)
    opts = page.locator(SIDE + ' option').all_inner_texts(); assert opts[:2] == ['원문 (처음 쓴 대사)', '일본어 (2/3)'] and '영어' in opts, opts
    P(page, "(() => { const e = %s; e.text = 'JA새'; __potato.store.commit('시험: 고치기'); })()" % EL('b2')); assert P(page, "__potato.cutx.langs.hasLang(%s, 'ja')" % EL('b2'))
    P(page, "__potato.cut.setLang('src')"); b2 = P(page, EL('b2')); assert b2['text'] == '새 대사' and b2['tr'] == {'ja': 'JA새'} and 'trf' not in b2, b2
    # 일본어로 보는 중에 영어로 번역해도 원문에서 옮겨요. 일본어 번역은 그대로
    P(page, "__potato.cut.setLang('ja')"); t = translate('English', wait='대사 3줄을 번역했어요')
    assert P(page, "__sent.at(-1).lines") == ['안녕?', 'BANG', '새 대사'] and P(page, "__potato.cut.langView()") == 'en'
    b = P(page, EL('b1')); assert b['text'] == 'EN:안녕?' and b['tr'] == {'src': '안녕?', 'ja': 'JA고침'}, b
    # 새로 넣은 대사만 번역하기
    P(page, "(() => { %s.push({ id: 'b3', type: 'bubble', shape: 'ellipse', x: 300, y: 1000, w: 240, h: 150, text: '셋째', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3 }); __potato.store.commit('시험'); })()" % ELS)
    translate('English', only=True, wait='대사 1줄을 번역했어요'); assert P(page, "__sent.at(-1).lines") == ['셋째'] and P(page, EL('b3') + ".text") == 'EN:셋째' and P(page, EL('b1') + ".text") == 'EN:안녕?'
    P(page, "__potato.settings.set('tr', { lang: 'English' })"); page.click('.vid-side >> text=대사 번역…'); page.wait_for_selector('.dlg >> text=지금 영어로 보고 있어서'); page.click('.dlg-foot >> text=취소')
    # 이 말 번역 지우기: 원문은 그대로, 되돌릴 수 있어요
    page.click('.vid-side >> text=영어 번역 지우기'); page.click('.dlg-foot >> text=지우기'); page.wait_for_timeout(100)
    b = P(page, EL('b1')); assert b['text'] == '안녕?' and b['trf'] == 1 and b['tr'] == {'src': '안녕?', 'ja': 'JA고침'} and P(page, EL('b3') + ".text") == '셋째', b
    page.locator('canvas.viewport').focus(); page.keyboard.press('Control+z'); W(page, EL('b1') + ".text === 'EN:안녕?' && " + EL('b3') + ".text === 'EN:셋째'")
    # 그림 속 글자 번역 덮개도 말마다: 다른 말로 보면 넣어 두고, 그 말로 오면 다시 보여요
    translate('Japanese', img=True, wait='그림 속 글자는 1곳을')
    ov = P(page, ELS + ".filter(e => e.from != null)"); assert len(ov) == 1 and ov[0]['ln'] == 'ja' and ov[0]['text'] == 'JA:그림' and P(page, "__potato.cut.langView()") == 'ja', ov
    assert P(page, EL('b1') + ".text") == 'JA:안녕?' and P(page, "__sent.filter(x => x.lines).at(-1).lines") == ['안녕?', 'BANG', '새 대사', '셋째']   # 영어로 보던 중이라 원문에서 다시 옮겨 일본어 칸을 새로 채워요
    P(page, "__potato.cut.setLang('src')"); assert P(page, ELS + ".filter(e => e.from != null).length") == 0 and len(P(page, PG + ".trOv.ja")) == 1
    translate('English', img=True, wait='그림 속 글자는 1곳을'); ov = P(page, ELS + ".filter(e => e.from != null)"); assert [o['ln'] for o in ov] == ['en'] and len(P(page, PG + ".trOv.ja")) == 1, ov
    P(page, "__potato.cut.setLang('ja')"); ov = P(page, ELS + ".filter(e => e.from != null)"); assert [o['text'] for o in ov] == ['JA:그림'] and len(P(page, PG + ".trOv.en")) == 1
    langs = P(page, "__potato.cutx.langs.langsIn(__potato.state.project.pages)"); assert langs == ['en', 'ja'], langs
    shot(page, '143-lang-over')

    # 대사 하나 AI로 다른 말로 옮기기도 그 말 칸에: 원문에서 옮기고, 원문은 그대로
    P(page, "__potato.cut.setLang('src')"); P(page, "__potato.cut.pick('b1')"); page.wait_for_timeout(100); page.click('.vid-side >> text=AI로 번역·다듬기…'); page.click('.dlg button:has-text("일본어로")'); page.wait_for_selector('.dlg .tx-opt')
    assert '안녕?' in P(page, "__sent.at(-1).one"); page.click('.dlg .tx-opt >> nth=1')
    b = P(page, EL('b1')); assert b['text'] == 'JA:둘' and b['tv'] == 'ja' and b['tr']['src'] == '안녕?' and P(page, "__potato.cut.langView()") == 'ja', b
    page.wait_for_selector('.toast >> text=지금 일본어로 보고 있어요'); P(page, "__potato.cut.pick('b1')"); page.wait_for_timeout(80); page.click('.vid-side >> text=AI로 번역·다듬기…'); page.click('.dlg button:has-text("더 짧게")'); page.wait_for_selector('.dlg .tx-opt')
    assert 'JA:둘' in P(page, "__sent.at(-1).one"); page.click('.dlg .tx-opt >> nth=0'); assert P(page, EL('b1') + ".text") == 'P:하나' and P(page, EL('b1') + ".tr.src") == '안녕?'   # 다듬기는 보이는 말 그대로 고쳐요
    P(page, "__potato.cut.pick(null)")
    # ---- 4) 언어별로 한꺼번에 내보내기: 말마다 폴더, 모든 페이지. 작업은 그대로 ----
    P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(100)
    P(page, "(() => { const p = __potato.state.project.pages[1]; p.els.push({ id: 'q1', type: 'bubble', shape: 'ellipse', x: 100, y: 100, w: 240, h: 150, text: '둘째 쪽', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, tr: { en: 'Page two' } }); __potato.state.project.activePage = __potato.state.project.pages[0].id; __potato.store.commit('시험'); })()")
    snap = P(page, "JSON.stringify(__potato.state.project.pages)")
    R = P(page, """(async () => { const r = await __potato.cut.langExportFiles(['src', 'ja', 'en']), hs = [];
      for (const f of r.files) { const u = new Uint8Array(await f.blob.arrayBuffer()); let x = 0; for (let i = 0; i < u.length; i += 7) x = (x * 31 + u[i]) >>> 0; hs.push(x); } return { names: r.files.map(f => f.name), hs }; })()""")
    assert len(R['names']) == 6 and [n.split('/')[0] for n in R['names']] == ['원문', '원문', '일본어', '일본어', '영어', '영어'] and all(n.endswith('.png') for n in R['names']), R['names']
    assert R['hs'][0] != R['hs'][2] and R['hs'][0] != R['hs'][4] and R['hs'][2] != R['hs'][4] and R['hs'][1] != R['hs'][5], R['hs']   # 말마다 다른 대사로 그려요
    assert P(page, "JSON.stringify(__potato.state.project.pages)") == snap   # 내보내도 작업은 그대로
    P(page, "window.showDirectoryPicker = undefined"); P(page, "__potato.run('cut.exportLangs')"); page.wait_for_selector('.dlg[aria-label="언어별로 한꺼번에 내보내기"]')
    assert page.locator('.dlg input[aria-label="원문 내보내기"]').is_checked() and page.locator('.dlg >> text=일본어 · 번역 4 / 5 (나머지 1개는 원문으로 나가요)').count() == 1
    page.uncheck('.dlg input[aria-label="영어 내보내기"]')
    with page.expect_download() as dl: page.click('.dlg-foot >> text=내보내기')
    z = zipfile.ZipFile(dl.value.path()); names = z.namelist()
    assert dl.value.suggested_filename.endswith('언어별.zip') and sorted(n.split('/')[0] for n in names) == ['원문', '원문', '일본어', '일본어'] and z.read(names[0])[:4] == b'\x89PNG', names
    assert P(page, "__potato.settings.get('cutLangOut').pick") == ['src', 'ja'] and P(page, "__potato.cmds().some(c => c.id === 'cut.exportLangs' && c.menu === '컷')")
    # 페이지 복제: 넣어 둔 덮개도 새 이름표로
    P(page, "__potato.run('cut.dupPage')"); ids = P(page, "__potato.state.project.pages.flatMap(p => [...p.els.map(e => e.id), ...Object.values(p.trOv || {}).flat().map(x => x.el.id)])"); assert len(ids) == len(set(ids)), ids
    P(page, "(() => { __potato.state.project.pages.splice(1, 1); __potato.state.project.activePage = __potato.state.project.pages[0].id; __potato.store.commit('시험'); })()")

    # ---- 5) 저장·다시 열기·백업에도 말마다 대사가 남아요 ----
    before = P(page, "JSON.stringify(__potato.state.project.pages)")
    R = P(page, """(async () => { const r = await __potato.backup.backupZip([__potato.state.project.id]); const info = await __potato.backup.readBackup(new File([r.blob], 'b.zip'));
      return JSON.stringify(info.projects.find(x => x.p.id === __potato.state.project.id).p.pages); })()""")
    assert R == before
    P(page, "__potato.store.saveNow()"); page.reload(); page.wait_for_function("window.__potato && __potato.cut && __potato.cutx && __potato.state.project.pages && __potato.state.project.pages.length === 2"); page.wait_for_timeout(300)
    if P(page, "__potato.settings.get('room')") != 'cut': page.keyboard.press('Alt+2'); page.wait_for_timeout(200)
    assert P(page, "JSON.stringify(__potato.state.project.pages)") == before and P(page, "__potato.cut.langView()") == 'ja' and page.locator(TOP).input_value() == 'ja'
    P(page, "__potato.cut.setLang('src')"); assert P(page, EL('b1') + ".text") == '안녕?' and P(page, ELS + ".filter(e => e.from != null).length") == 0
    # 예전 작업(말 칸이 없는 것)은 그대로 열리고 그려져요: 보는 말을 바꿔도 대사는 원문 그대로
    P(page, """(() => { const p = __potato.state.project.pages[1]; p.els = [{ id: 'o1', type: 'bubble', shape: 'ellipse', x: 100, y: 100, w: 240, h: 150, text: '옛 대사', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3 },
      { id: 'o2', type: 'bubble', shape: 'box', x: 100, y: 400, w: 100, h: 50, text: 'Hi', from: '안녕', size: 20, color: '#111111', fill: '#ffffff', bw: 0, tail: false, tx: 100, ty: 450 }]; __potato.store.commit('시험: 예전'); })()""")
    old = P(page, "JSON.stringify(__potato.state.project.pages[1])"); P(page, "__potato.cut.setLang('ja')"); P(page, "__potato.cut.setLang('src')")
    assert P(page, "JSON.stringify(__potato.state.project.pages[1])") == old   # 예전 덮개(말이 없는 것)도 그대로 남아요
    # ---- 6) 검토에서 더한 것: 다른 말로 볼 때 복사한 대사를 원문으로 보며 붙여넣기, 여러 말풍선 글자에 맞추기 ----
    P(page, "__potato.cut.setLang('ja')"); P(page, "__potato.cut.pick('b1')"); P(page, "__potato.run('cut.copy')"); ja1 = P(page, EL('b1') + ".text")
    P(page, "__potato.cut.setLang('src')"); n0 = P(page, ELS + ".length"); P(page, "__potato.run('cut.paste')"); pz = P(page, ELS + ".at(-1)")
    assert P(page, ELS + ".length") == n0 + 1 and pz['text'] == '안녕?' and 'tv' not in pz and pz['tr']['ja'] == ja1, pz   # 원문으로 보는 페이지에는 원문으로 붙어요
    P(page, "__potato.cut.setLang('ja')"); assert P(page, ELS + ".at(-1).text") == ja1; P(page, "__potato.cut.setLang('src')")
    P(page, """(() => { const p = __potato.state.project.pages[1]; p.els = [0, 1, 2].map(i => ({ id: 'f' + i, type: 'bubble', shape: 'ellipse', x: 100, y: 100 + i * 300, w: 100, h: 80, text: '이것은 꽤 긴 대사예요 한 줄로', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3, tail: false, tx: 0, ty: 0 }));
      __potato.state.project.activePage = p.id; __potato.store.commit('시험: 맞추기'); })()""")
    P(page, "__potato.run('cut.selectAll')"); assert len(P(page, "__potato.cut.selected()")) == 3
    P(page, "__potato.run('cut.fitText')"); fs = P(page, "__potato.state.project.pages[1].els.map(e => [e.w, e.h])")
    assert fs[0] == fs[1] == fs[2] and fs[0][0] > fs[0][1], fs   # 같은 대사면 같은 크기 (둘째부터 좁고 길쭉해지지 않아요)
    P(page, "(() => { window.fetch = window.__f0; })()"); assert not errs, errs
    print('cutlines ok')
    br.close()
