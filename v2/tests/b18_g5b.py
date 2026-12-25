# 베타 17 검수 고침 시험 2차 (컷: 언어별 대사·번역 묶음): 22·85번
#  22 다른 언어로 보며 손으로 번역을 써도(대사 칸) 커진 말풍선이 겹치지 않게 그 언어 자리만 잡고, 원문 자리·꼬리는 그대로예요.
#     꼬리 끌기·모서리 손잡이·가로 칸으로 바꿔도 원문은 그대로, 그 언어로 보는 중에 '대사 번역…'을 해도 한꺼번에 자리를 잡아요.
#     언어별 내보내기 창의 '자리 다시 잡기', 일본어는 낱말 가운데서 줄을 바꾸지 않아요 ('渋|滞' 대신 '渋滞')
#  85 '이번 판에 새로 생긴 것'의 '언어마다 대사' 자세히가 사용법의 제 줄로 가요 (모든 자세히 열쇠가 실제 줄을 가리켜요)
import json, os
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
PAGE = 'file://' + DIST
P = lambda page, js, *a: page.evaluate(js, *a)
PG = "__potato.state.project.pages[0]"
SIDE = '.vid-side select[aria-label="보는 언어"]'
SCRIPT = '# 1화\n강태오: 오늘도 늦었네.\n윤재혁: 미안, 차가 막혀서.\n(속마음) 윤재혁: 사실은 일부러 늦었는데.\n\n강태오: 운동이나 하자.\n윤재혁: 좋아. 오늘은 하체야.\n나레이션: 그날 밤, 체육관에는 둘만 남았다.\n강태오: ...\n윤재혁: 왜 그렇게 봐?\n'
JA = {'오늘도 늦었네.': '今日も遅れたな。', '미안, 차가 막혀서.': 'ごめん、渋滞してて。', '운동이나 하자.': 'トレーニングでもしよう。', '좋아. 오늘은 하체야.': 'いいね。今日は下半身だ。', '왜 그렇게 봐?': 'なんでそんなに見るんだ？', '그날 밤, 체육관에는 둘만 남았다.': 'その夜、ジムには二人だけが残った。'}
EN = {'오늘도 늦었네.': "You're late again today.", '미안, 차가 막혀서.': 'Sorry, traffic was terrible.', '운동이나 하자.': "Let's just work out.", '좋아. 오늘은 하체야.': "Sure. Today's leg day.", '왜 그렇게 봐?': 'Why are you staring at me like that?', '그날 밤, 체육관에는 둘만 남았다.': 'That night, only the two of them remained in the gym.'}
MOCK = """((JA, EN) => { __potato.settings.set('apiKey', 'k'); window.__f0 = window.fetch;
  window.fetch = async (u, o) => { if (!String(u).includes('generativelanguage')) return __f0(u, o); const b = JSON.parse(o.body), sys = b.systemInstruction.parts.map(p => p.text).join(' ');
    const L = JSON.parse(b.contents[0].parts.map(p => p.text || '').find(t => t.trim().startsWith('[')) || '[]'), D = /English/.test(sys) ? EN : JA;
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(L.map(x => D[x] || x)) }] }, finishReason: 'STOP' }] }), { status: 200 }); }; })"""
# 말풍선마다 자리 (원문과 견줄 것), 컷 밖으로 나간 만큼, 겹침·꼬리 닿음·컷 밖 (crowd)
GEOM = """(() => { const pg = %s, pn = pg.els.filter(e => e.type === 'panel');
  const panelOf = e => { const cx = e.x + e.w / 2, cy = e.y + e.h / 2; return pn.find(o => cx >= o.x && cx <= o.x + o.w && cy >= o.y && cy <= o.y + o.h); };
  return { bs: Object.fromEntries(pg.els.filter(e => e.type === 'bubble').map(e => { const p = panelOf(e); return [e.id, { text: e.text, g: [e.x, e.y, e.w, e.h, e.tx, e.ty], out: p ? Math.max(0, p.x - e.x, p.y - e.y, e.x + e.w - p.x - p.w, e.y + e.h - p.y - p.h) : -1 }]; })),
    crowd: [...__potato.cutx.langs.crowd(pg)], lv: pg.lv || 'src' }; })()""" % PG

def same(a, b, tol=0.01):
    return all(abs(x - y) <= tol for x, y in zip(a, b))

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    ctx = br.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
    ctx.route('https://**', lambda r: r.abort())
    page = ctx.new_page(); page.set_default_timeout(20000)
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.cut && __potato.cutx && __potato.store")
    page.keyboard.press('Alt+2'); page.click('.empty-room >> text=위아래 2컷'); page.wait_for_timeout(300)
    P(page, MOCK + "(%s, %s)" % (json.dumps(JA, ensure_ascii=False), json.dumps(EN, ensure_ascii=False)))
    geom = lambda: P(page, GEOM)
    def fresh():   # 위아래 2컷에 대본을 '말풍선으로 넣기'로 (부록 재현 길 그대로)
        P(page, "(() => { const pg = %s; pg.els = pg.els.filter(e => e.type === 'panel'); delete pg.lv; delete pg.trOv; __potato.store.commit('시험: 비우기'); __potato.cut.pick(null); })()" % PG)
        P(page, "__potato.run('cut.script')"); page.wait_for_selector('.dlg textarea'); page.fill('.dlg textarea', SCRIPT); page.wait_for_timeout(500)
        page.click('.dlg-foot >> text=말풍선으로 넣기'); page.wait_for_timeout(500); page.keyboard.press('Escape'); P(page, "__potato.cut.pick(null)"); page.wait_for_timeout(100)
        g = geom(); assert len(g['bs']) == 8 and g['crowd'] == [] and all(b['out'] == 0 for b in g['bs'].values()), g
        return g
    def back_same(G0, what):
        P(page, "__potato.cut.setLang('src')"); page.wait_for_timeout(100); g = geom()
        bad = [(G0['bs'][i]['text'], G0['bs'][i]['g'], g['bs'][i]['g']) for i in G0['bs'] if not same(G0['bs'][i]['g'], g['bs'][i]['g'])]
        assert not bad and g['crowd'] == [], (what, bad, g['crowd'])
    def tidy(g, what):
        assert g['crowd'] == [] and all(b['out'] < 0.5 for b in g['bs'].values()), (what, g['crowd'], [(b['text'], b['g'], b['out']) for b in g['bs'].values() if b['out'] >= 0.5])
    def toast_wait(w):
        page.wait_for_function("w => [...document.querySelectorAll('.toast:not([data-old])')].some(t => t.textContent.includes(w))", arg=w); page.wait_for_timeout(150)
    old_toasts = lambda: P(page, "document.querySelectorAll('.toast').forEach(t => { t.dataset.old = 1; })")

    # ---- 22-1: 부록 재현 길 (손으로 쓴 번역) ----
    G0 = fresh()
    for lang, T in (('ja', JA), ('en', EN)):
        P(page, "__potato.cut.pick(null)"); page.wait_for_timeout(100); page.locator(SIDE).first.select_option(lang); page.wait_for_timeout(250)
        for eid, src in P(page, "%s.els.filter(e => e.type === 'bubble').map(e => [e.id, (e.tr && e.tr.src) || e.text])" % PG):
            if src not in T: continue
            P(page, "id => __potato.cut.pick(id)", eid); page.wait_for_timeout(80)
            ta = page.locator('.vid-side textarea[aria-label="대사"]'); ta.fill(T[src]); ta.dispatch_event('change'); page.wait_for_timeout(60)
        P(page, "__potato.cut.pick(null)"); g = geom(); assert g['lv'] == lang; tidy(g, 'hand ' + lang)
        if lang == 'ja': GJ = g
    back_same(G0, 'hand')   # 원문 자리·크기·꼬리 끝이 그대로
    page.click('.vid-side >> text=언어별로 한꺼번에 내보내기…'); page.wait_for_selector('.dlg[aria-label="언어별로 한꺼번에 내보내기"]')
    assert page.locator('.dlg .lang-crowd').count() == 0; page.click('.dlg-foot >> text=취소')
    # 일본어 줄 바꾸기: '渋滞'을 가운데서 끊지 않아요 (줄 앞의 、。っ도 앞 낱말에 붙어요)
    jid = next(i for i, b in GJ['bs'].items() if b['text'].startswith('ごめん'))
    lines = P(page, "id => { const e = %s.els.find(o => o.id === id); return __potato.cut.wrapLines({ ...e, text: 'ごめん、渋滞してて。' }, (e.size || 30) * 5.4); }" % PG, jid)
    assert len(lines) >= 2 and not any(l.endswith('渋') for l in lines) and not any(l.startswith(('、', '。')) for l in lines), lines
    l2 = P(page, "id => { const e = %s.els.find(o => o.id === id); return __potato.cut.wrapLines({ ...e, text: 'その夜、ジムには二人だけが残った。' }, (e.size || 30) * 4.2); }" % PG, jid)
    assert not any(l.startswith(('っ', '、', '。')) for l in l2) and not any(l.endswith('二') for l in l2), l2
    l3 = P(page, "id => { const e = %s.els.find(o => o.id === id); return __potato.cut.wrapLines({ ...e, text: 'トレーニング' }, (e.size || 30) * 2.2); }" % PG, jid)
    assert len(l3) >= 3 and ''.join(l3) == 'トレーニング', l3   # 한 줄보다 긴 낱말은 글자 단위로 (말풍선 밖으로 넘치지 않게)
    print('22-1 ok (손으로 쓴 번역)')

    # ---- 22-2: 영어로 보며 꼬리 끌기·모서리 손잡이·가로 칸·글자에 맞추기 → 원문은 그대로 ----
    P(page, "__potato.cut.setLang('en')"); page.wait_for_timeout(150)
    vid = next(i for i, b in G0['bs'].items() if b['text'] == '오늘도 늦었네.')
    P(page, "id => __potato.cut.pick(id)", vid); page.wait_for_timeout(150)
    vb = page.locator('.viewport').bounding_box(); V = P(page, "__potato.cut.view()")
    SX = lambda x: vb['x'] + V['ox'] + x * V['zoom']; SY = lambda y: vb['y'] + V['oy'] + y * V['zoom']
    e0 = P(page, "id => %s.els.find(o => o.id === id)" % PG, vid)
    page.mouse.move(SX(e0['tx']), SY(e0['ty'])); page.mouse.down(); page.mouse.move(SX(e0['tx'] + 60), SY(e0['ty'] + 20), steps=4); page.mouse.up(); page.wait_for_timeout(100)
    e1 = P(page, "id => %s.els.find(o => o.id === id)" % PG, vid); assert abs(e1['tx'] - e0['tx'] - 60) < 3 and abs(e1['ty'] - e0['ty'] - 20) < 3, (e0, e1)
    page.mouse.move(SX(e1['x'] + e1['w']), SY(e1['y'] + e1['h'])); page.mouse.down(); page.mouse.move(SX(e1['x'] + e1['w'] + 40), SY(e1['y'] + e1['h'] + 20), steps=4); page.mouse.up(); page.wait_for_timeout(100)
    e2 = P(page, "id => %s.els.find(o => o.id === id)" % PG, vid); assert e2['w'] > e1['w'] + 20, (e1, e2)
    page.fill('.vid-side input[aria-label="가로"]', str(int(e2['w']) + 30)); page.keyboard.press('Tab'); page.wait_for_timeout(100)
    assert P(page, "id => %s.els.find(o => o.id === id).w" % PG, vid) == int(e2['w']) + 30
    P(page, "__potato.run('cut.fitText')"); page.wait_for_timeout(100)
    P(page, "__potato.cut.pick(null)"); page.wait_for_timeout(100); eN = P(page, "id => %s.els.find(o => o.id === id)" % PG, vid); back_same(G0, 'en tail/handle/width/fit')
    P(page, "__potato.cut.setLang('en')"); page.wait_for_timeout(100); e3 = P(page, "id => %s.els.find(o => o.id === id)" % PG, vid)
    G = lambda e: [e['x'], e['y'], e['w'], e['h'], e['tx'], e['ty']]
    assert same(G(eN), G(e3)) and not same(G(e0), G(e3), 5), (eN, e3)   # 영어 크기·꼬리는 영어에만 남아요
    print('22-2 ok (꼬리·손잡이·가로 칸)')

    # ---- 22-3: 언어별 내보내기 창의 '자리 다시 잡기' ----
    G1 = geom(); sid = next(i for i, b in G1['bs'].items() if b['text'] == "Let's just work out."); nid = next(i for i, b in G1['bs'].items() if b['text'].startswith('That night'))
    dy = G1['bs'][nid]['g'][1] + 30 - G1['bs'][sid]['g'][1]   # 영어 말풍선을 해설 상자 위로 옮겨 겹치게 (영어 자리만)
    P(page, "([id, dy]) => { const e = %s.els.find(o => o.id === id); e.y += dy; e.ty += dy; __potato.cutx.langs.moveHere([e], 0, dy); __potato.store.commit('시험: 겹치게'); }" % PG, [sid, dy])
    assert geom()['crowd'], '겹치게 만들지 못했어요'
    P(page, "__potato.cut.setLang('src')"); page.wait_for_timeout(100)   # 원문으로 보는 중에 창을 열어도 돼요
    page.click('.vid-side >> text=언어별로 한꺼번에 내보내기…'); page.wait_for_selector('.dlg .lang-crowd')
    assert '영어' in page.locator('.dlg .lang-crowd').inner_text(); old_toasts()
    page.click('.dlg button:has-text("자리 다시 잡기")'); toast_wait('자리를 다시 잡았어요')
    assert page.locator('.dlg[aria-label="언어별로 한꺼번에 내보내기"]').count() == 1 and page.locator('.dlg .lang-crowd').count() == 0 and page.locator('.dlg button:has-text("자리 다시 잡기")').count() == 0
    page.click('.dlg-foot >> text=취소'); assert geom()['lv'] == 'src'; back_same(G0, 'resettle')
    P(page, "__potato.cut.setLang('en')"); page.wait_for_timeout(100); tidy(geom(), 'resettle en')
    page.keyboard.press('Control+z'); page.wait_for_timeout(100)   # 되돌리기 한 번에 ('영어로 보기' 앞의 '자리 다시 잡기')
    page.keyboard.press('Control+z'); page.wait_for_timeout(100); P(page, "__potato.cut.setLang('en')"); page.wait_for_timeout(100)
    assert geom()['crowd'], '되돌리기로 겹친 자리가 돌아와야 해요'
    print('22-3 ok (자리 다시 잡기)')

    # ---- 22-4: 그 언어로 보는 중에 '대사 번역…' (원문을 빌려 보여 주는 중) ----
    G0 = fresh()
    for api, k in (('Japanese', 'ja'), ('English', 'en')):
        P(page, "l => __potato.cut.setLang(l)", k); P(page, "l => __potato.settings.set('tr', { lang: l, all: false, tone: '' })", api)
        page.click('.vid-side >> text=대사 번역…'); page.wait_for_selector('.dlg[aria-label="대사 번역"]'); old_toasts(); page.click('.dlg-foot >> text=번역하기'); toast_wait('번역했어요')
        g = geom(); assert g['lv'] == k; tidy(g, 'ai in view ' + k)
    back_same(G0, 'ai in view')
    print('22-4 ok (그 언어로 보는 중 번역)')

    # ---- 85: '이번 판에 새로 생긴 것'의 자세히가 모두 사용법의 실제 줄로 ----
    page.keyboard.press('F1'); page.wait_for_selector('.help'); page.wait_for_timeout(200)
    sec = '.help-sec[data-sec="이번 판에 새로 생긴 것"]'
    assert page.locator(sec + ' tr[data-row="언어마다 대사"]').count() == 1 and page.locator(sec + ' tr[data-row="말마다 대사"]').count() == 0
    rows = [r for r in page.locator(sec + ' tr').all() if r.locator('button.link >> text=자세히').count()]
    assert len(rows) >= 8, len(rows)
    for r in rows:
        name = r.get_attribute('data-row'); P(page, "document.querySelectorAll('.help tr.help-hit').forEach(t => t.classList.remove('help-hit'))")
        r.locator('button.link >> text=자세히').click(); page.wait_for_timeout(80)
        hit = P(page, "[...document.querySelectorAll('.help tr.help-hit')].map(t => [t.closest('.help-sec').dataset.sec, t.dataset.row])")
        assert len(hit) == 1 and hit[0][0] != '이번 판에 새로 생긴 것', (name, hit)
        if name == '언어마다 대사': assert hit[0] == ['컷 작업실', '언어마다 대사 (번역해도 원문은 그대로)'], hit
    page.keyboard.press('Escape')
    html = open(DIST, encoding='utf-8').read(); assert '번역할 언어</span>' in html and '번역할 말<' not in html   # 영상 자막 번역 창도 '언어'
    print('85 ok')

    assert not errs, errs
    br.close()
print('b18_g5b ok')
