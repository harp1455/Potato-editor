"""제미나이가 잠깐 바쁘거나 끊겼을 때 스스로 다시 해 보고, 오래 걸리면 멈출 수 있어요. 요금이 두 번 나갈 수 있는 요청(영상 만들기)은 함부로 다시 보내지 않아요. 진짜 제미나이로는 보내지 않아요 (흉내 응답)."""
import os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)


def ok(c, what, *more):
    assert c, (what, *more)
    print('  ok', what)


# PLAN = 요청마다 할 일을 차례로: 숫자(그 상태로 거절), 'net'(연결 실패), 'hang'(답이 안 옴), 그 밖(정상). 다 쓰면 정상
FAKE = """(() => { window.SENT = []; window.PLAN = []; window.ERR = null; __potato.settings.set('apiKey', 'k'); __potato.settings.set('krw', 1000);
  const c = document.createElement('canvas'); c.width = c.height = 16; const png = c.toDataURL('image/png').split(',')[1], J = (o, status = 200) => new Response(JSON.stringify(o), { status });
  window.fetch = async (u, o = {}) => { u = String(u); if (!u.includes('generativelanguage')) throw new TypeError('막음'); const m = o.method || 'GET', b = o.body ? JSON.parse(o.body) : null, rec = { u, m, t: performance.now(), sig: o.signal }; SENT.push(rec);
    const p = PLAN.shift();
    if (p === 'net') throw new TypeError('Failed to fetch');
    if (p === 'hang') return new Promise(() => {});
    if (p && typeof p === 'number') return J({ error: { message: 'busy', ...(ERR || {}) } }, p);
    if (u.includes('/files/')) return new Response(new Uint8Array([1, 2, 3]));
    if (u.includes('/interactions')) return m === 'POST' ? J(/tts/.test(b.model) ? { id: 'a', status: 'completed', outputs: [{ type: 'audio', data: btoa('x'.repeat(480)), mime_type: 'audio/l16;rate=24000' }] } : { id: 'v', status: 'in_progress' }) : J({ id: 'v', status: 'completed', steps: [{ content: [{ type: 'video', uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc', mime_type: 'video/mp4' }] }] });
    const pic = !!(b.generationConfig || {}).responseModalities, last = b.contents[0].parts.at(-1).text; let text = 'ok';
    if (/JSON array of lines/.test(JSON.stringify(b.systemInstruction || ''))) text = JSON.stringify(JSON.parse(last).map(t => 'T:' + t));
    if (/Give 3 different/.test(JSON.stringify(b.systemInstruction || ''))) text = JSON.stringify({ options: ['가', '나', '다'] });
    return J({ candidates: [{ content: { parts: pic ? [{ inlineData: { mimeType: 'image/png', data: png } }] : [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10 } }); };
  // 요청 하나를 하고 { 결과 또는 오류 코드, 보낸 수, 걸린 시간, 알림 글 }을 받아요
  window.T = async (plan, f, opt = {}) => { SENT.length = 0; PLAN = [...plan]; const say = [], t0 = performance.now(); let r; try { r = await f({ onRetry: t => say.push(t), ...opt }); r = r && r.text ? r.text : 'ok'; } catch (e) { r = e.code; window.MSG = e.message; } return { r, n: SENT.length, ms: performance.now() - t0, say: say.filter(Boolean), end: say.at(-1) }; };
  window.GEN = o => __potato.api.generate('write', 'gemini-3.8-flash', { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }, o);
  window.VID = o => __potato.api.animate('gemini-omni-1.2-flash', '', '', '16:9', '720p', { pollMs: 5, ...o });
  window.DUB = o => __potato.api.speak('gemini-3.8-flash-tts', '안녕', '', 'Kore', o); })()"""
wait_toast = lambda page, t: page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=t)
hush = lambda page: P(page, "document.querySelectorAll('.toast:not(.busy)').forEach(t => t.remove())")

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(15000); errs = []
    page.add_init_script("window.__poteLab = { editByText: true, draft: true }")
    page.on('pageerror', lambda e: errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.cut && __potato.gem && __potato.image && __potato.store")
    P(page, FAKE)
    ok(P(page, "__potato.api.retry.waits.join() + '|' + __potato.api.retry.limit") == '3000,10000,25000|300000', '기다리는 시간은 3초·10초·25초, 답은 5분까지 기다려요')
    P(page, "Object.assign(__potato.api.retry, { waits: [10, 20, 30] })")

    # 1) 바쁨(503)·한도(429)·서버 오류(500)·연결 끊김은 스스로 다시
    for plan, n in [([503, 503], 3), ([429], 2), ([500, 502, 504], 4), (['net'], 2)]:
        r = P(page, "p => T(p, GEN)", plan); ok(r['r'] == 'ok' and r['n'] == n and len(r['say']) >= n - 1 and r['end'] == '', f'{plan} → 다시 해서 됐어요', r)
    ok('다시 해요 (1/3)' in P(page, "T([503], GEN)")['say'][0], '기다리는 동안 이유와 몇 번째인지 알려요')
    r = P(page, "T([503, 503, 503, 503, 503], GEN)"); ok(r['r'] == 'http' and r['n'] == 4 and '구글 서버가' in P(page, 'MSG'), '세 번 다시 해도 안 되면 알려요', r, P(page, 'MSG'))
    r = P(page, "T(['net', 'net', 'net', 'net'], GEN)"); ok(r['r'] == 'net' and r['n'] == 3, '연결이 안 되면 두 번까지만', r)
    # 2) 다시 해도 소용없는 것은 바로 알려요
    for plan, code in [([400], 'bad'), ([403], 'key'), ([404], 'model')]:
        r = P(page, "p => T(p, GEN)", plan); ok(r['r'] == code and r['n'] == 1, f'{plan}은 다시 하지 않아요', r)
    P(page, "ERR = { details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] }")
    r = P(page, "T([429], GEN)"); ok(r['r'] == 'quota' and r['n'] == 1 and '오늘' in P(page, 'MSG'), '하루 한도는 기다려도 안 풀리니 바로 알려요', r)
    # 3) 구글이 알려 준 기다릴 시간을 따라요. 너무 길면 기다리지 않아요
    P(page, "ERR = { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '0.4s' }] }")
    r = P(page, "T([429], GEN)"); ok(r['r'] == 'ok' and r['ms'] >= 390, '구글이 알려 준 만큼 기다려요', r)
    P(page, "ERR = { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '3600s' }] }")
    r = P(page, "T([429], GEN)"); ok(r['r'] == 'quota' and r['n'] == 1 and r['ms'] < 1000, '한 시간 뒤라고 하면 바로 알려요', r); P(page, "ERR = null")
    # 4) 답이 안 오면 끝없이 기다리지 않고, 그 요청은 끊어요
    P(page, "__potato.api.retry.limit = 200"); r = P(page, "T(['hang'], GEN)"); P(page, "__potato.api.retry.limit = 300000")
    ok(r['r'] == 'time' and r['n'] == 1 and P(page, "SENT[0].sig.aborted"), '답이 오지 않으면 멈추고 알려요 (다시 보내지 않아요)', r)
    # 5) 멈추기: 답을 기다리는 중에도, 다시 하려고 쉬는 중에도 바로
    for plan in (['hang'], [503]):
        P(page, "__potato.api.retry.waits = [60000]"); r = P(page, "p => { const c = new AbortController(); setTimeout(() => c.abort(), 80); return T(p, GEN, { signal: c.signal }); }", plan)
        ok(r['r'] == 'stop' and r['n'] == 1 and r['ms'] < 2000, f'멈추기 {plan}', r)
    P(page, "__potato.api.retry.waits = [10, 20, 30]")
    r = P(page, "(() => { const c = new AbortController(); c.abort(); return T([], GEN, { signal: c.signal }); })()"); ok(r['r'] == 'stop' and r['n'] == 0, '이미 멈췄으면 보내지 않아요', r)

    # 6) 영상 만들기는 비싸요: 받아들이지 않은 것이 확실할 때(503·429)만 다시 보내고, 애매하면(500·연결 끊김) 다시 보내지 않아요
    posts = lambda: P(page, "SENT.filter(s => s.m === 'POST').length")
    r = P(page, "T([503], VID)"); ok(r['r'] == 'ok' and posts() == 2, '영상: 바쁘면 다시', r)
    for p, code in ((500, 'http'), ('net', 'net')):
        r = P(page, "p => T([p], VID)", p); ok(r['r'] == code and posts() == 1, f'영상: {p}이면 다시 보내지 않아요 (두 번 만들지 않게)', r)
    # 이미 만들고 있는 영상은 물어보는 길·받는 길이 끊겨도 놓치지 않아요
    r = P(page, "T([0, 'net', 503, 0, 'net'], VID)"); ok(r['r'] == 'ok' and posts() == 1, '영상: 물어보다·받다가 끊겨도 이어서 받아요', r)
    r = P(page, "T([503, 'net'], DUB)"); ok(r['r'] == 'ok' and r['n'] == 3, '더빙은 다시 해요', r)

    # 7) 컷 '모든 페이지 번역': 둘째 쪽에서 멈추면 첫 쪽은 남고 셋째 쪽은 보내지 않아요
    page.keyboard.press('Alt+2'); page.wait_for_timeout(200)
    for i in range(3): P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(80)
    P(page, """(() => { __potato.state.project.pages.forEach((pg, i) => { pg.els = [{ id: 'b' + i, type: 'bubble', shape: 'ellipse', x: 100, y: 100, w: 240, h: 150, text: '대사' + i, size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3 }]; }); __potato.store.commit('시험: 대사'); })()""")
    n = P(page, "__potato.state.project.pages.length"); TX = "__potato.state.project.pages.map(p => p.els[0].text)"
    P(page, "SENT.length = 0; PLAN = [0, 'hang']; __potato.settings.set('tr', { lang: 'Korean', all: true })"); P(page, "__potato.run('cut.translate')")
    page.wait_for_selector('.dlg[aria-label="대사 번역"]'); page.click('.dlg-foot >> text=번역하기')
    page.wait_for_function("SENT.length === 2"); page.click('.toast.busy button:has-text("멈추기")'); wait_toast(page, '번역을 멈췄어요')
    t = [x for x in P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent)") if '멈췄어요' in x][0]
    ok(P(page, "SENT.length") == 2 and P(page, TX) == ['T:대사0'] + [f'대사{i}' for i in range(1, n)] and '1줄' in t, '멈추면 거기까지 한 것은 남아요', t, P(page, TX))
    ok(page.locator('.toast.err').count() == 0 and page.locator('.toast.busy').count() == 0, '멈춘 것은 오류가 아니에요')
    page.keyboard.press('Control+z'); page.wait_for_timeout(200); ok(P(page, TX)[0] == '대사0', '되돌리기 한 번에 처음으로')

    # 8) 다시 하는 중이라고 알림에 보이고, 끝나면 원래 글로 돌아와요. 도는 동안 다른 작업으로 바꾸려 하면 '멈추고 바꾸기'를 고를 수 있어요
    P(page, "__potato.store.newCanvas('그림판', 640, 480); __potato.store.commit('시험: 그림판')"); page.keyboard.press('Alt+1'); page.wait_for_timeout(200)
    def edit(plan):
        hush(page); P(page, "p => { SENT.length = 0; PLAN = p; }", plan); P(page, "__potato.run('ai.editByText')"); page.fill('.dlg textarea', '밤으로'); page.click('.dlg-foot >> text=고치기'); page.wait_for_selector('.toast.busy')
    P(page, "__potato.api.retry.waits = [1500]"); edit([503, 'hang']); wait_toast(page, '구글 서버가 바빠요'); ok(True, '알림에 이유가 보여요', page.locator('.toast.busy').inner_text())
    page.wait_for_function("document.querySelector('.toast.busy').textContent.startsWith('제미나이가 그림을 고치는 중이에요.')"); ok(True, '다시 보내면 원래 글로 돌아와요')
    pid = P(page, '__potato.state.project.id'); P(page, "__potato.run('file.new')"); page.click('.dlg-foot >> text=만들기'); page.wait_for_selector('.dlg >> text=아직 도는 중이에요'); t = page.locator('.dlg').last.inner_text()
    ok('제미나이가 그림을 고치는 중이에요.' in t and '멈추고 바꾸기' in t and '고치는 중이에요.멈추기' not in t, '작업을 바꾸려 하면 멈출 수 있어요', t)
    page.click('.dlg-foot >> text=멈추고 바꾸기'); page.wait_for_function("!document.querySelector('.toast.busy')"); ok(P(page, "SENT[1].sig.aborted"), '멈추고 바꾸면 보낸 요청도 끊어요')
    page.wait_for_function('id => __potato.state.project.id !== id', arg=pid); page.wait_for_function("!document.querySelector('.dlg')")

    # 9) 대사 번역·다듬기 창: 창을 닫으면 보낸 요청도 끊어요
    P(page, "__potato.api.retry.waits = [10, 20, 30]"); page.keyboard.press('Alt+2'); page.wait_for_timeout(200)
    if not P(page, "(__potato.state.project.pages || []).length"): P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(100)
    P(page, """(() => { const pg = __potato.state.project.pages[0]; pg.els = [{ id: 'q1', type: 'bubble', shape: 'ellipse', x: 100, y: 100, w: 240, h: 150, text: '안녕', size: 28, color: '#111111', fill: '#ffffff', bc: '#111111', bw: 3 }]; __potato.store.commit('시험'); __potato.cut.pick('q1'); SENT.length = 0; PLAN = ['hang']; __potato.cut.aiTextDialog(); })()""")
    page.click('.dlg button:has-text("더 짧게")'); page.wait_for_function("SENT.length === 1"); page.click('.dlg-foot >> text=닫기'); page.wait_for_function("SENT[0].sig.aborted"); ok(True, '창을 닫으면 요청을 끊어요')
    # 10) 대사 초안도 멈출 수 있어요
    hush(page); P(page, "SENT.length = 0; PLAN = ['hang']; __potato.run('cut.draft')"); page.click('.dlg-foot >> text=대사 받기'); page.wait_for_function("SENT.length === 1"); page.click('.toast.busy button:has-text("멈추기")'); wait_toast(page, '멈췄어요')
    ok(P(page, "__potato.state.project.pages[0].els[0].text") == '안녕' and page.locator('.toast.err').count() == 0, '대사 초안 멈추기: 대사는 그대로예요')
    assert not errs, errs
    br.close()
print('통과')
