"""beta.17 검수 고침 — 제미나이·키·AI 문구 묶음 (진짜 제미나이·구글로는 보내지 않아요: 흉내 응답, 가짜 보안 저장소).
  17) HTML판: 키를 '이 창에만 기억'으로 고를 수 있고(브라우저 저장 공간에 남지 않아요), 다른 HTML 파일이 읽을 수 있다고 솔직하게 알려요
      키를 치고 Tab·Enter 없이 바로 '이 창에만 기억'을 한 번 눌러도 먹어요. 되살린 설정이 '이 창에만 기억'을 가져오면 키도 그대로 옮겨요
  33) 구글이 다른 모델로 보내는 3.5 Flash는 그 모델(3.6 Flash)의 요금으로 세요
  35) 키가 틀려서 실패한 뒤 키를 고치면 자동 자막이 다시 받아쓰기 모델로 해요. '이 키로 못 쓰는 모델'은 그 키에만 기억해요
  40) 보안 저장소에 넣지 못한 뒤 키를 지우면, 다시 켜도 예전 키가 되살아나지 않아요
  62) 모델 고르기: 고른 모델의 값을 칸 아래 한 줄로 보이고, 설정 칸에서는 이름이 잘리지 않아요. '1K 그림' 대신 '보통 크기 그림'
  78) 영상 작업실 AI 칸의 '번역·자막'에 자동 자막이 있어요 (자막·글자 메뉴에도 그대로)
  81·82) 사용법: 글 모델은 설정에서, 나머지는 그 창에서 고른다고 나눠 적고, 말로 그림 고치기는 실험실에서 켠다고 알려요
  83) 자동 자막 창은 '자막·글자 메뉴 › 더 얹기·자막'을 가리켜요
  84) 알림·창·API 사용 기록에는 'gemini-…' 코드 대신 목록의 모델 이름을 써요
  (2차) 긴 모델 이름을 골라도 설정 창의 모델 칸이 창 밖으로 나가지 않아요
  92) HTML판 키 안내가 어디에 저장되고 무엇을 조심할지 적어요 ('예전과 같은 곳' 없음)
  101) 모델 설명은 해요체, 날짜에 해(2026년)를 붙여요
python3 -I tests/b18_g7.py"""
import json, math, os, struct, tempfile, wave, zlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)
toasts = lambda page: page.evaluate("[...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | ')")
hush = lambda page: P(page, "document.querySelectorAll('.toast:not(.busy)').forEach(t => t.remove())")
D = tempfile.mkdtemp()
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))


def png(name, w, h, col):
    rows = b''.join(b'\x00' + bytes(col) * w for _ in range(h)); p = os.path.join(D, name)
    open(p, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')); return p


def wav(name, sr, samples):
    p = os.path.join(D, name); w = wave.open(p, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, v)) * 32767)) for v in samples)); w.close(); return p


PICS = [png('빨강.png', 300, 200, (220, 60, 50, 255)), png('초록.png', 300, 200, (40, 170, 90, 255))]
TONE = wav('말소리.wav', 24000, [0.5 * math.sin(i * 0.2) for i in range(24000 * 4)])
SPY = os.path.join(D, 'spy.html'); open(SPY, 'w').write('<!doctype html><meta charset="utf-8"><title>다른 HTML</title><p>다른 파일</p>')


def ok(c, what, *more):
    assert c, (what, *more)
    print('  ok', what)


READY = "window.__potato && __potato.models && __potato.cost && __potato.video && __potato.store"
SETTINGS = "JSON.parse(localStorage.getItem('pote.settings') || '{}')"
KEY = "__potato.models.key"
# 흉내 제미나이: 키 'bad'는 구글처럼 400 'API key not valid', STT.status가 200이 아니면 받아쓰기 모델만 실패
MOCK = """(() => { window.SENT = []; window.STT = { status: 200 };
  const J = (x, s = 200) => new Response(JSON.stringify(x), { status: s });
  window.fetch = async (u, o = {}) => { u = String(u); if (!u.includes('generativelanguage')) throw new TypeError('막음'); const b = o.body ? JSON.parse(o.body) : null, key = (o.headers || {})['x-goog-api-key']; SENT.push({ u, key });
    if (key === 'bad') return J({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }, 400);
    if (u.endsWith('/interactions')) {
      if (STT.status !== 200) return J({ error: { message: 'models/gemini-transcribe-1 is not found' } }, STT.status);
      const W = [['안녕하세요.', 0.2, 0.8], ['좋아요', 1.0, 1.4]];
      return J({ id: 'interactions/t1', status: 'completed', model: b.model, usage: { total_input_tokens: 100, total_output_tokens: 20 },
        steps: [{ type: 'model_output', content: [{ type: 'text', text: W.map(w => w[0]).join(' '), annotations: W.map(([t, s, e]) => ({ type: 'word_info', text: t, speaker: 'spk_1', start_offset: s + 's', end_offset: e + 's' })) }] }] });
    }
    return J({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [{ s: 0.5, e: 1.5, t: '예전 방식' }] }) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 50 } }); }; })()"""
VAULT = """(() => { const S = () => JSON.parse(sessionStorage.getItem('__vault') || '{}'), W = o => sessionStorage.setItem('__vault', JSON.stringify(o));
  window.__TAURI__ = { core: { invoke: async (cmd, a) => { const mode = sessionStorage.getItem('__vaultMode') || '';
    if (mode === 'broken') throw 'store';
    if (cmd === 'r2_secret_set') { if (mode === 'store') throw 'store'; const o = S(); o[a.id] = a.value; W(o); return null; }
    if (cmd === 'r2_secret_get') return S()[a.id] || null;
    if (cmd === 'r2_secret_del') { const o = S(); delete o[a.id]; W(o); return null; }
    throw new Error('no ' + cmd); } } }; })()"""
LS = "JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])))"
# 다른 HTML 파일이 읽는 저장 공간 (IndexedDB 'pote'의 설정 한 벌 더 포함)
IDB = """async () => { const db = await new Promise((r, j) => { const q = indexedDB.open('pote'); q.onsuccess = () => r(q.result); q.onerror = j; });
  const out = []; for (const n of db.objectStoreNames) out.push(await new Promise(r => { const q = db.transaction(n).objectStore(n).getAll(); q.onsuccess = () => r(JSON.stringify(q.result.filter(v => !(v instanceof Blob)))); q.onerror = () => r(''); }));
  db.close(); return out.join(' '); }"""
MEASURE = """sel => [...document.querySelectorAll(sel)].filter(s => s.offsetParent).map(s => { const c = document.createElement('canvas').getContext('2d'), cs = getComputedStyle(s); c.font = cs.fontSize + ' ' + cs.fontFamily; const t = s.options[s.selectedIndex].text; return [t, Math.round(c.measureText(t).width), s.clientWidth - 28]; })"""


def boot(br, app=False, vw=1280, vh=720):
    ctx = br.new_context(viewport={'width': vw, 'height': vh}); page = ctx.new_page(); page.set_default_timeout(20000); errs = []
    page.on('pageerror', lambda e: errs.append(str(e))); ctx.route('https://**', lambda r: r.abort())
    page.add_init_script("window.__poteLab = { editByText: true, dub: true, vsub: true }")
    if app: page.add_init_script(VAULT)
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function(READY)
    return ctx, page, errs


def reload(page):
    page.reload(); page.wait_for_function(READY); page.wait_for_timeout(300)


def api_tab(page):
    P(page, "__potato.run('app.settings')"); page.click('.set-tab >> text=AI와 API'); page.wait_for_selector('.dlg .key-place')


with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    ctx, page, errs = boot(br)

    # ---- 33·101·84) 모델 표 ----
    c = lambda m, t: P(page, "a => __potato.cost.costOf({ model: a[0], in: 1e6, out: 1e6, t: a[1] })", [m, t])
    for t in (1798113600000, 1798891200000):   # 2026-12-24, 2027-01-02
        ok(c('gemini-3.5-flash', t) == c('gemini-3.6-flash', t), '33) 3.5 Flash는 구글이 보내는 3.6 Flash의 요금으로 세요', t, c('gemini-3.5-flash', t), c('gemini-3.6-flash', t))
    ok(abs(c('gemini-2.5-pro', 1795000000000) - 11.25) < 1e-9 and abs(c('gemini-omni-1.1-flash', 1796600000000) - 13.5) < 1e-9, '끝나기 전 기록은 그 모델의 예전 요금 그대로 (2.5 Pro 11월, Omni 1.1 12월 5일)')
    tips = P(page, "[...new Set(['text', 'image', 'tts'].flatMap(u => __potato.models.table.modelsFor(u).map(m => m.tip).filter(Boolean)))]")
    ok(tips and not [t for t in tips if t.endswith(('쌈', '비쌈', '꼼꼼함', '좋음', '빠름'))] and all(t.endswith(('요', '모델')) for t in tips), '101) 모델 설명은 해요체', tips)
    ok(all('2026년' in t for t in tips if '나온 새 모델' in t), '101) 새 모델 날짜에 해를 붙여요', tips)
    gone = P(page, "['gemini-2.5-pro', 'gemini-4-argon', 'gemini-3.5-flash'].map(m => __potato.models.pick.noteOf('text', 'b18', m))")
    ok(all('gemini-' not in g for g in gone) and 'Gemini 2.5 Pro 모델은 구글이 2026년 12월 1일에 끝냈어요' in gone[0] and '(추천: Gemini 3.8 Flash)' in gone[0] and 'Gemini 4 Carbon 모델로' in gone[1], '84) 끝난 모델 알림은 목록의 이름으로', gone)
    ok(P(page, "__potato.models.pick.priceLine('image', 'gemini-nano-banana-3')").startswith('고른 모델: 보통 크기 그림 한 장 약') and P(page, "__potato.models.pick.priceLine('text', '내-모델')") == '', "62) 값 한 줄: '1K' 대신 '보통 크기 그림', 요금표에 없는 이름은 빈칸")

    # ---- 81·82) 사용법 ----
    P(page, "__potato.run('help.guide')"); page.wait_for_selector('.dlg[aria-label="사용법"]'); helpT = page.locator('.dlg[aria-label="사용법"]').inner_text()
    ok('글 모델은 설정 > AI와 API에서 골라요. 말로 그림 고치기, AI 더빙, AI 영상(고급), 영상 자막 번역(읽기·번역 모델)은 그 창 안의 모델 목록에서 골라요' in helpT, '81) 모델 고르는 곳을 두 문장으로 나눠 적어요')
    ok("설정 > 실험실에서 '말로 그림 고치기'를 켜면" in helpT and '1K 그림' not in helpT and 'gemini-transcribe-1' not in helpT, '82) 말로 그림 고치기는 실험실에서 켠다고 알려요')
    ok("'이 창에만 기억'" in helpT and '이 PC' not in helpT, "92) 키 보관 사용법: '이 컴퓨터'로 맞추고 고를 수 있다고 적어요")
    page.keyboard.press('Escape')

    # ---- 17·92·62) HTML판 키 칸 ----
    api_tab(page)
    note = page.locator('.dlg .key-place').inner_text()
    ok('이 브라우저(크롬 등) 안에 저장' in note and '파일로 연 다른 HTML 파일' in note and '여러 사람이 쓰는' in note and '예전과 같은 곳' not in note, '17·92) 어디에 두는지, 다른 HTML이 읽을 수 있다는 것, 조심할 것을 적어요', note)
    ok(page.locator('.dlg input[name="keyKeep"]').count() == 2 and page.is_checked('.dlg input[name="keyKeep"] >> nth=0'), "17) HTML판: '이 브라우저에 저장'(처음 그대로)과 '이 창에만 기억'을 골라요")
    m = P(page, MEASURE, '.dlg select[aria-label="글 모델"]')
    ok(m and m[0][1] <= m[0][2], '62) 설정 칸에서는 글 모델 이름과 값이 잘리지 않아요', m)
    ok(page.locator('.dlg .model-price').inner_text().startswith('고른 모델: 대사 20줄 번역 약'), '62) 고른 모델의 값을 칸 아래 한 줄로')
    page.select_option('.dlg select[aria-label="글 모델"]', 'gemini-3.1-flash-lite')
    fit = P(page, "() => { const s = document.querySelector('.dlg select[aria-label=\"글 모델\"]'), p = document.querySelector('.set-pane'), b = document.querySelector('.dlg-body'); return [s.getBoundingClientRect().right, p.getBoundingClientRect().right, p.scrollWidth - p.clientWidth, b.scrollWidth - b.clientWidth]; }")
    ok(fit[0] <= fit[1] and fit[2] <= 0 and fit[3] <= 0, '(2차) 가장 긴 모델 이름을 골라도 칸이 설정 창 밖으로 나가지 않아요 (화살표가 보여요)', fit)
    ok('약 4.3원' in page.locator('.dlg .model-price').inner_text() or '원' in page.locator('.dlg .model-price').inner_text(), '긴 이름일 때도 값은 아래 줄에 다 보여요')
    ok(not P(page, "[...document.querySelectorAll('.dlg select option')].filter(o => /gemini-/.test(o.title)).length"), "84) 목록 위에 마우스를 올려도 'gemini-…' 코드가 뜨지 않아요")
    page.select_option('.dlg select[aria-label="글 모델"]', 'gemini-3.8-flash')
    K1 = 'AIzaSyKEEPONE' + 'a' * 26
    page.fill('.dlg input[aria-label="API 키"]', K1); page.keyboard.press('Tab'); page.wait_for_function("k => JSON.parse(localStorage.getItem('pote.settings')).apiKey === k", arg=K1)
    spy = ctx.new_page(); spy.goto('file://' + SPY)
    ok(K1 in spy.evaluate("JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])))"), '(안내가 맞아요) 저장해 두면 파일로 연 다른 HTML도 키를 읽어요')
    page.click('.dlg label:has-text("이 창에만 기억")'); page.wait_for_timeout(200)
    ok(P(page, SETTINGS)['apiKey'] == '' and P(page, SETTINGS)['keyKeep'] == 'tab' and P(page, KEY + ".geminiKey()") == K1, "17) '이 창에만 기억'을 고르면 저장해 둔 키를 지우고 이 창에서만 써요")
    ok('AIza' not in spy.evaluate("JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])))"), '17) 그러면 다른 HTML 파일은 키를 읽지 못해요')
    note = page.locator('.dlg .key-place').inner_text()
    ok('이 창에만 기억하고 어디에도 저장하지 않아요' in note and '설치판을 권해요' in note and '보관함 그림' in note, '17) 이 창에만 기억할 때도 그림은 브라우저에 있다고 솔직하게 적어요', note)
    K2 = 'AIzaSyTABTWO' + 'b' * 27
    page.fill('.dlg input[aria-label="API 키"]', K2); page.keyboard.press('Tab'); page.wait_for_function("k => __potato.models.key.geminiKey() === k", arg=K2)
    ok(P(page, SETTINGS)['apiKey'] == '' and 'AIza' not in spy.evaluate("JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])))"), '17) 이 창에만 기억하는 동안 새로 넣은 키도 어디에도 적지 않아요')
    P(page, MOCK); P(page, "__potato.settings.set('adult', true)"); P(page, "__potato.models.api.generate('write', 'gemini-3.8-flash', { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] })")
    ok(P(page, "SENT.at(-1).key") == K2, '17) 요청은 이 창에 기억한 키로 보내요')
    page.keyboard.press('Escape'); P(page, "__potato.run('help.usage')"); page.wait_for_selector('.dlg[aria-label="API 사용 기록"]'); ut = page.locator('.dlg[aria-label="API 사용 기록"]').inner_text()
    ok('Gemini 3.8 Flash' in ut and 'gemini-' not in ut, "84) API 사용 기록 표에도 모델 이름으로 (코드 없음)", ut[-300:])
    page.keyboard.press('Escape'); api_tab(page)
    # 다른 곳(예전 코드)이 설정에 키를 적어도 곧 이 창의 메모리로 옮겨요
    P(page, "__potato.settings.set('apiKey', 'AIzaSyOTHER' + 'c'.repeat(28))"); page.wait_for_function("JSON.parse(localStorage.getItem('pote.settings')).apiKey === ''")
    ok(P(page, KEY + ".geminiKey()").startswith('AIzaSyOTHER'), '17) 설정에 적힌 키도 이 창의 메모리로 옮겨요')
    page.keyboard.press('Escape'); reload(page)
    ok(P(page, KEY + ".geminiKey()") == '' and P(page, KEY + ".keepMode()") == 'tab', '17) 새로 고치면 키를 잊고, 고른 방식은 그대로예요')
    api_tab(page); ok(page.is_checked('.dlg input[name="keyKeep"] >> nth=1'), "다시 열면 '이 창에만 기억'이 골라져 있어요")
    K3 = 'AIzaSySAVE' + 'd' * 29
    page.fill('.dlg input[aria-label="API 키"]', K3); page.keyboard.press('Tab'); page.wait_for_function("k => __potato.models.key.geminiKey() === k", arg=K3)
    page.click('.dlg label:has-text("이 브라우저에 저장")'); page.wait_for_timeout(200)
    ok(P(page, SETTINGS)['apiKey'] == K3 and P(page, SETTINGS)['keyKeep'] == 'save', "'이 브라우저에 저장'으로 돌리면 지금 키를 저장해요")
    page.keyboard.press('Escape'); spy.close()

    # ---- 78·83·84·35) 영상 작업실: AI 칸, 자동 자막 ----
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(PICS); page.wait_for_function("__potato.state.project.media.length >= 2")
    page.click('.media >> nth=0'); page.click('.media >> nth=1', modifiers=['Shift']); page.click('.vid-bar >> text=고른 그림 넣기'); page.wait_for_function("__potato.state.project.sequences[0].scenes.length === 2")
    with page.expect_file_chooser() as fc: P(page, "__potato.run('video.audio')")
    fc.value.set_files(TONE); page.wait_for_function("(__potato.state.project.sequences[0].audios || []).length === 1"); hush(page)
    page.click('[aria-label="오른쪽 패널"] .zone-tab >> text=AI'); page.wait_for_selector('.ai-sec')
    sec = page.locator('.ai-sec:has(h3.sec:text-is("번역·자막"))')
    ok(sec.count() == 1 and '자동 자막' in sec.inner_text() and '영상 자막 번역' in sec.inner_text(), "78) 영상 작업실 AI 칸의 '번역·자막'에 자동 자막이 있어요", page.locator('[aria-label="오른쪽 패널"] .zone-body').inner_text()[:300])
    page.keyboard.press('Control+k'); page.wait_for_selector('.pal-input'); page.fill('.pal-input', '자동 자막')
    ok(page.locator('.pal-item:has-text("자동 자막") .pal-menu').first.inner_text() == '자막·글자', '78) 자막·글자 메뉴에도 그대로 있어요 (명령 찾기의 자리)')
    page.keyboard.press('Escape')
    sec.locator('button:has-text("자동 자막")').click(); page.wait_for_selector('.dlg[aria-label="자동 자막"]'); t = page.locator('.dlg[aria-label="자동 자막"]').inner_text()
    ok("자막·글자 메뉴 › 더 얹기·자막 › '자막을 SRT 파일로 저장'" in t and '영상 메뉴' not in t, "83) 자동 자막 창은 '자막·글자 메뉴'를 가리켜요", t)
    ok('gemini-' not in t and 'Gemini Transcribe 1' in t, "84) 자동 자막 창에는 모델 이름만 (코드 없음)", t)
    page.keyboard.press('Escape')
    AC = "__potato.video.vautocap"
    P(page, MOCK); P(page, "__potato.api.retry.waits = [10, 10, 10]; %s.sttUse(true); __potato.settings.set('apiKey', 'bad'); SENT.length = 0" % AC)
    n = P(page, AC + ".autoCaps({ t0: 0, t1: 4, src: 'ko' })")
    ok(n == 0 and 'API 키가 맞지 않아요' in toasts(page), '35) 키가 틀리면 받아쓰기·예전 방식 모두 안 되고 키를 확인하라고 알려요', toasts(page)); hush(page)
    P(page, "__potato.settings.set('apiKey', 'good'); SENT.length = 0"); n = P(page, AC + ".autoCaps({ t0: 0, t1: 4, src: 'ko' })"); S = P(page, "SENT")
    ok(n >= 1 and S[0]['u'].endswith('/interactions') and S[0]['key'] == 'good', '35) 키를 고치면 바로 받아쓰기 모델로 해요 (예전 방식으로 묶이지 않아요)', [x['u'] for x in S])
    ok('받아쓰기 전용 모델(Gemini Transcribe 1)로' in toasts(page) and 'gemini-' not in toasts(page), '84) 끝난 알림에도 모델 이름만', toasts(page))
    P(page, "document.activeElement && document.activeElement.blur()"); page.keyboard.press('Control+z'); hush(page)
    # 이 키로 받아쓰기 모델을 못 쓰면(404) 그 키로는 예전 방식만, 키를 바꾸면 다시 받아쓰기 모델로
    P(page, "STT.status = 404; SENT.length = 0"); P(page, AC + ".autoCaps({ t0: 0, t1: 4, src: 'ko' })")
    ok('이 키에서 그 모델을 찾지 못했어요' in toasts(page) and '예전 방식인 Gemini 3.8 Flash 모델로' in toasts(page), '받아쓰기 모델이 없으면 예전 방식으로 하고 모델 이름으로 알려요', toasts(page))
    page.keyboard.press('Control+z'); hush(page); P(page, "SENT.length = 0"); P(page, AC + ".autoCaps({ t0: 0, t1: 4, src: 'ko' })")
    ok(not [x for x in P(page, "SENT") if x['u'].endswith('/interactions')], '같은 키로는 못 쓰는 받아쓰기 모델에 다시 보내지 않아요')
    page.keyboard.press('Control+z'); hush(page); P(page, "STT.status = 200; __potato.settings.set('apiKey', 'good2'); SENT.length = 0"); P(page, AC + ".autoCaps({ t0: 0, t1: 4, src: 'ko' })")
    ok(P(page, "SENT[0].u").endswith('/interactions'), '35) 키를 바꾸면 받아쓰기 모델을 다시 해 봐요')
    assert not errs, errs
    ctx.close()

    # ---- 17) 키를 치고 Tab·Enter 없이 바로 '이 창에만 기억'을 한 번 누르면 (흔히 하는 차례) ----
    ctx, page, errs = boot(br); api_tab(page)
    K0 = 'AIzaSyCLICK' + 'e' * 28
    page.click('.dlg input[aria-label="API 키"]'); page.keyboard.type(K0)
    page.click('.dlg label:has-text("이 창에만 기억")'); page.wait_for_timeout(900)   # 설정 한 벌 더(IndexedDB)는 0.4초 모았다가 적어요
    ok(page.is_checked('.dlg input[name="keyKeep"] >> nth=1') and P(page, SETTINGS).get('keyKeep') == 'tab' and P(page, KEY + ".geminiKey()") == K0, "17) 키를 넣고 바로 누른 '이 창에만 기억' 한 번이 먹어요", P(page, SETTINGS).get('keyKeep'))
    ok('이 창에만 기억하고' in page.locator('.dlg .key-place').inner_text() and page.input_value('.dlg input[aria-label="API 키"]') == K0, '안내 글도 바뀌고 키 칸의 키도 그대로예요')
    spy = ctx.new_page(); spy.goto('file://' + SPY)
    ok('AIza' not in spy.evaluate(LS) and 'AIza' not in spy.evaluate(IDB), '17) 다른 HTML 파일은 브라우저 저장 공간(설정·한 벌 더) 어디에서도 키를 못 읽어요')
    page.keyboard.press('Escape'); reload(page)
    ok(P(page, KEY + ".geminiKey()") == '' and 'AIza' not in spy.evaluate(LS) and 'AIza' not in spy.evaluate(IDB), '17) 새로 고치면 키를 잊어요')
    # 되살린 설정(백업·설정 한 벌 더)이 '이 창에만 기억'을 가져오면, 브라우저에 저장해 둔 키도 이 창으로 옮겨요 (안내 글과 실제가 같게)
    api_tab(page); page.click('.dlg label:has-text("이 브라우저에 저장")'); page.wait_for_timeout(100)
    page.click('.dlg input[aria-label="API 키"]'); page.keyboard.type(K0); page.keyboard.press('Enter'); page.wait_for_function("k => JSON.parse(localStorage.getItem('pote.settings')).apiKey === k", arg=K0)
    page.keyboard.press('Escape'); reload(page)
    ok(P(page, "__potato.settings.adopt({ keyKeep: 'tab' })") == ['keyKeep'] and P(page, SETTINGS)['apiKey'] == '' and P(page, KEY + ".geminiKey()") == K0 and P(page, KEY + ".keyPlace().where") == 'tab', "17) 되살린 설정이 '이 창에만 기억'이면 저장해 둔 키를 지우고 이 창에서만 써요")
    page.wait_for_timeout(700); ok('AIza' not in spy.evaluate(LS) and 'AIza' not in spy.evaluate(IDB), '그 뒤에는 다른 HTML 파일이 키를 못 읽어요')
    api_tab(page); ok('이 창에만 기억하고' in page.locator('.dlg .key-place').inner_text() and page.is_checked('.dlg input[name="keyKeep"] >> nth=1'), '안내 글도 이 창에만 기억한다고 적어요')
    page.keyboard.press('Escape'); spy.close()
    assert not errs, errs
    ctx.close()

    # ---- 40) 설치판: 금고에 넣지 못한 뒤 지운 키가 되살아나지 않아요 ----
    ctx, page, errs = boot(br, app=True)
    A, B = 'AIzaSyVAULTA' + 'a' * 27, 'AIzaSyPLAINB' + 'b' * 27
    vault = lambda: json.loads(P(page, "sessionStorage.getItem('__vault') || '{}'"))
    ok(P(page, KEY + ".setKey(%s)" % json.dumps(A)) == 'os' and vault().get('gemini-key') == A, '40) ① 키 A는 보안 저장소에')
    P(page, "sessionStorage.setItem('__vaultMode', 'store')")
    ok(P(page, KEY + ".setKey(%s)" % json.dumps(B)) == 'plain' and P(page, SETTINGS)['apiKey'] == B and 'gemini-key' not in vault(), '40) ② 넣지 못하면 설정에 두고, 금고의 옛 키 A는 지워요', vault())
    P(page, KEY + ".setKey('')")
    ok(P(page, SETTINGS)['apiKey'] == '' and 'gemini-key' not in vault(), '40) ③ 키를 지우면 설정·금고 모두 비어요')
    P(page, "sessionStorage.setItem('__vaultMode', '')"); reload(page)
    ok(P(page, KEY + ".geminiKey()") == '' and P(page, KEY + ".keyPlace().where") == 'os', '40) ④ 다시 켜도 예전 키 A가 되살아나지 않아요')
    # 금고가 아예 안 될 때 지우면 표시해 두고, 다음에 켤 때 금고에 남은 키를 쓰지 않고 지워요
    P(page, KEY + ".setKey(%s)" % json.dumps(A)); P(page, "sessionStorage.setItem('__vaultMode', 'broken')")
    ok(P(page, KEY + ".setKey('')") == 'plain' and P(page, KEY + ".geminiKey()") == '' and P(page, SETTINGS).get('geminiKeyDrop') is True and vault().get('gemini-key') == A, '40) 금고를 못 지우면 지웠다고 표시해 둬요')
    P(page, "sessionStorage.setItem('__vaultMode', '')"); reload(page)
    ok(P(page, KEY + ".geminiKey()") == '' and 'gemini-key' not in vault() and not P(page, SETTINGS).get('geminiKeyDrop'), '40) 다음에 켤 때 남은 키를 쓰지 않고 지워요')
    ok(P(page, KEY + ".setKey(%s)" % json.dumps(B)) == 'os' and P(page, KEY + ".geminiKey()") == B, '그 뒤 새 키는 다시 보안 저장소에')
    api_tab(page); kn = page.locator('.dlg .key-place').inner_text()
    ok(page.locator('.dlg input[name="keyKeep"]').count() == 0, '설치판에는 고르기가 없어요 (늘 보안 저장소)')
    ok('이 컴퓨터의 보안 저장소' in kn and '이 PC' not in kn, "92) 설치판 안내도 '이 컴퓨터'로", kn)
    P(page, "sessionStorage.setItem('__vaultMode', 'store')"); page.fill('.dlg input[aria-label="API 키"]', A); page.keyboard.press('Tab')
    page.wait_for_function("() => document.querySelector('.dlg .key-place').innerText.includes('보안 저장소에 키를 넣지 못해서')")
    ok(P(page, SETTINGS)['apiKey'] == A, '설치판: 키 칸에서 넣다가 보안 저장소가 안 되면 안내 글이 바로 바뀌어요')
    P(page, "sessionStorage.setItem('__vaultMode', '')")
    page.keyboard.press('Escape')
    assert not errs, errs
    ctx.close()
    br.close()
print('통과')
