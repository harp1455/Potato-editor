"""API 금액: 그림 모델도 요금표대로 세고, 기록이 500개를 넘어도 이번 달 금액이 줄지 않고, '말로 그림 고치기'도 보내기 전에 예상 금액을 보여요. 진짜 제미나이로는 보내지 않아요 (흉내 응답)."""
import os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)


def ok(c, what, *more):
    assert c, (what, *more)
    print('  ok', what)


FAKE = """(() => { window.__sent = []; __potato.settings.set('apiKey', 'k'); __potato.settings.set('krw', 1000);
  const c = document.createElement('canvas'); c.width = c.height = 16; const png = c.toDataURL('image/png').split(',')[1];
  window.USE = { promptTokenCount: 1000, candidatesTokenCount: 100, thoughtsTokenCount: 0 };
  window.fetch = async (u, o) => { u = String(u); if (!u.includes('generativelanguage')) throw new TypeError('막음'); const b = JSON.parse(o.body); __sent.push(b);
    const pic = !!(b.generationConfig || {}).responseModalities;
    return new Response(JSON.stringify({ candidates: [{ content: { parts: pic ? [{ inlineData: { mimeType: 'image/png', data: png } }] : [{ text: 'ok' }] }, finishReason: 'STOP' }], usageMetadata: USE }), { status: 200 }); }; })()"""
CHIP = "(document.querySelector('.st-api') || {}).textContent || ''"

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(15000); errs = []
    page.add_init_script("window.__poteLab = { editByText: true }")
    page.on('pageerror', lambda e: errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.cost && __potato.gem && __potato.image")
    P(page, FAKE)

    # 1) 요금표: 구글 요금표(2026-12-22)에 있는 모델은 '모름'이 아니에요. 그림은 그림 토큰 요금으로 세요
    c = lambda row: P(page, "r => __potato.cost.costOf(r)", {'t': 1797984000000, **row})   # 2026-12-23
    near = lambda a, b: a is not None and abs(a - b) < 1e-9
    ok(near(c({'model': 'gemini-3.1-flash-image', 'in': 1000, 'out': 1220, 'img': 1120}), 1000 * .5e-6 + 100 * 3e-6 + 1120 * 60e-6), '나노 바나나 2: 글은 글 요금, 그림은 그림 요금')
    ok(near(c({'model': 'gemini-3.1-flash-image', 'in': 0, 'out': 1120}), 1120 * 60e-6), '예전 기록(그림 토큰을 따로 안 적음)은 받은 것을 그림으로 봐요: 한 장 약 $0.067')
    ok(near(c({'model': 'gemini-nano-banana-3', 'in': 0, 'out': 1120, 'img': 1120}), .0336), '나노 바나나 3: 1K 한 장 $0.0336')
    ok(near(c({'model': 'gemini-3-pro-image', 'in': 0, 'out': 1120, 'img': 1120}), 1120 * 120e-6), '나노 바나나 프로')
    ok(near(c({'model': 'gemini-3.1-flash-lite-image', 'in': 0, 'out': 1120, 'img': 1120}), .0336), '나노 바나나 2 라이트')
    ok(near(c({'model': 'gemini-2.5-flash-image', 'in': 0, 'out': 1290, 'img': 1290}), 1290 * 30e-6), '예전 나노 바나나는 글 모델 요금으로 세지 않아요')
    for m, i, o in [('gemini-4-hydrogen', 1.5, 7.5), ('gemini-4-neon', 3, 15), ('gemini-4-carbon', 4, 20), ('gemini-transcribe-1', 1.25, 7.5), ('gemini-3.1-flash-lite', .25, 1.5), ('gemini-3.8-flash', .75, 3.75)]:
        ok(near(c({'model': m, 'in': 1e6, 'out': 0}), i) and near(c({'model': m, 'in': 0, 'out': 1e6}), o), f'{m} ${i} / ${o}')
    ok(c({'model': 'gemini-모르는-모델', 'in': 10, 'out': 10}) is None, '모르는 모델은 그대로 모름')

    # 2) 그림을 받은 요청은 그림 토큰 수를 같이 적어요
    P(page, "USE = { promptTokenCount: 1000, candidatesTokenCount: 1220, thoughtsTokenCount: 50, candidatesTokensDetails: [{ modality: 'TEXT', tokenCount: 100 }, { modality: 'IMAGE', tokenCount: 1120 }] }")
    P(page, "__potato.api.generate('edit', 'gemini-3.1-flash-image', { contents: [], generationConfig: { responseModalities: ['IMAGE'] } })")
    r = P(page, "JSON.parse(localStorage.getItem('pote.usage'))[0]")
    ok(r['img'] == 1120 and r['out'] == 1220 and r['th'] == 50, '기록에 그림 토큰이 남아요', r)

    # 3) 답이 막히거나 잘려도 구글은 요금을 받아요. 그래서 그것도 세요
    P(page, """(async () => { localStorage.removeItem('pote.usage'); const f = window.fetch;
      window.fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [] }, finishReason: 'MAX_TOKENS' }], usageMetadata: { promptTokenCount: 10, thoughtsTokenCount: 8000 } }), { status: 200 });
      try { await __potato.api.generate('write', 'gemini-3.8-flash', { contents: [] }); } catch (e) { window.CUT = e.code; } window.fetch = f; })()""")
    ok(P(page, "[CUT, JSON.parse(localStorage.getItem('pote.usage') || '[]').map(r => r.th).join()]") == ['cut', '8000'], '잘린 답도 금액에 들어가요')

    # 4) 한 달에 500번을 넘게 써도 이번 달 금액이 줄지 않아요 (목록은 최근 500개만 남아요)
    P(page, "localStorage.removeItem('pote.usage'); localStorage.removeItem('pote.usageOld'); USE = { promptTokenCount: 1000000, candidatesTokenCount: 0 }")
    P(page, "(async () => { for (let i = 0; i < 520; i++) await __potato.api.generate('translate', 'gemini-3.5-flash-lite', { contents: [] }); __potato.emit(); })()")   # 한 번에 $0.3
    n = P(page, "JSON.parse(localStorage.getItem('pote.usage')).length")
    ok(n == 500, '목록은 500개까지', n)
    page.wait_for_function(f"{CHIP}.startsWith('API 156,000원')", timeout=5000)
    ok(True, '상태 줄은 520번 모두 센 금액이에요')
    P(page, "__potato.run('help.usage')"); page.wait_for_selector('.dlg[aria-label="API 사용 기록"]')
    t = page.locator('.dlg[aria-label="API 사용 기록"] table.plan').first.inner_text()
    ok(t.count('156,000원') == 3, '사용 기록 창의 오늘·이번 달·전체도 같아요', t)
    ok('최근 500번' in page.locator('.dlg[aria-label="API 사용 기록"]').inner_text(), '작업별 합계는 최근 500번이라고 적어요')

    # 5) 기록 지우기는 물어본 뒤에, 모아 둔 합계까지 지워요
    page.click('.dlg button:has-text("기록 지우기")'); page.wait_for_selector('.dlg >> text=이번 달 금액도 0원부터')
    page.click('.dlg button:has-text("취소")'); page.wait_for_timeout(100)
    ok(P(page, "JSON.parse(localStorage.getItem('pote.usage')).length") == 500, '취소하면 그대로예요')
    page.keyboard.press('Escape'); P(page, "document.querySelectorAll('.dlg .dlg-head .icon-btn').forEach(b => b.click()); __potato.run('help.usage')")
    page.click('.dlg button:has-text("기록 지우기")'); page.wait_for_selector('.dlg >> text=이번 달 금액도 0원부터'); page.locator('.dlg button.danger:has-text("지우기")').click(); page.wait_for_timeout(150)
    ok(P(page, "[localStorage.getItem('pote.usage'), localStorage.getItem('pote.usageOld')]") == [None, None], '지우면 합계도 0이에요')
    page.wait_for_function(f"{CHIP} === 'API 0원'")
    ok(P(page, "document.querySelector('.status').textContent.split('API').length - 1") == 1, '상태 줄의 API 금액 칸은 하나예요', P(page, "document.querySelector('.status').textContent"))

    # 6) '말로 그림 고치기': 보내기 전에 예상 금액, 끝나면 쓴 금액
    P(page, "__potato.store.newCanvas('그림판', 640, 480); __potato.store.commit('시험: 그림판')")
    P(page, "__potato.settings.set('room', 'image'); __potato.settings.set('imageModel', 'gemini-3.1-flash-image'); __potato.emit(); __potato.run('ai.editByText')"); page.wait_for_selector('.dlg[aria-label="말로 그림 고치기"]')
    e1 = page.locator('.dlg .api-est').inner_text()
    ok('예상 금액 약 68원' in e1 and '그림 1장' in e1, '예상 금액이 보여요', e1)
    page.select_option('.dlg select[aria-label="그림 모델"]', 'gemini-nano-banana-3'); e2 = page.locator('.dlg .api-est').inner_text()   # 모델 칸은 요금이 보이는 목록이에요 (검수 9번)
    ok('예상 금액 약 35원' in e2, '모델을 바꾸면 금액도 바뀌어요', e2)
    page.select_option('.dlg select[aria-label="그림 모델"]', '__custom'); page.fill('.dlg input[aria-label="그림 모델"]', '내-모델'); ok('요금을 몰라요' in page.locator('.dlg .api-est').inner_text(), '모르는 모델이면 모른다고 해요')
    P(page, "USE = { promptTokenCount: 1000, candidatesTokenCount: 1120, candidatesTokensDetails: [{ modality: 'IMAGE', tokenCount: 1120 }] }")
    page.select_option('.dlg select[aria-label="그림 모델"]', 'gemini-nano-banana-3'); page.fill('.dlg textarea', '밤으로'); page.click('.dlg button:has-text("고치기")')
    page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('고친 그림을 새 레이어로') && t.textContent.includes('방금 쓴 금액 약 35원'))")
    ok(True, '끝나면 쓴 금액을 알려 줘요')
    assert not errs, errs
    br.close()
print('통과')
