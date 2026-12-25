"""제미나이 모델과 키 (beta.15 검수 6~10번): 진짜 제미나이로는 보내지 않아요 (흉내 응답).
  6) 말로 그림 고치기의 기본 모델이 gemini-nano-banana-3이고, 예전 기본값을 쓰던 설정만 한 번 옮겨요 (직접 적은 모델은 그대로)
  7) 영상 자막 번역의 기본 번역 모델이 gemini-3.8-flash이고, 끝난 gemini-4-argon 설정을 옮겨요. 실험실 설명은 화면 속 자막을 읽는다고 적어요
  8) 자동 자막이 받아쓰기 전용 모델(gemini-transcribe-1)의 낱말 시각으로 자막을 나누고, 안 되면 예전 방식으로 물러나며 어느 쪽인지 알려요
  9) 모델 이름 칸 대신 요금이 보이는 목록 + '직접 입력…' (끝난 모델은 목록에 없어요). 이름과 요금은 표 하나(core/models.js)
  10) 설치판에서는 제미나이 키를 보안 저장소에 두고, 예전 키는 넣고 다시 읽은 뒤에만 설정에서 지워요. 오류 기록에는 키가 남지 않아요
python3 -I tests/gemmodels.py"""
import base64, json, math, os, struct, tempfile, wave, zlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)
toasts = lambda page: page.evaluate("[...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | ')")
hush = lambda page: P(page, "document.querySelectorAll('.toast:not(.busy)').forEach(t => t.remove())")
def undo(page): P(page, "document.activeElement && document.activeElement.blur()"); page.keyboard.press('Control+z'); page.wait_for_timeout(150)
D = tempfile.mkdtemp()
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))


def png(name, w, h, col):
    rows = b''.join(b'\x00' + bytes(col) * w for _ in range(h)); p = os.path.join(D, name)
    open(p, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')); return p


def wav(name, sr, samples):
    p = os.path.join(D, name); w = wave.open(p, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(b''.join(struct.pack('<h', int(max(-1, min(1, v)) * 32767)) for v in samples)); w.close(); return p


PICS = [png('빨강.png', 300, 200, (220, 60, 50, 255)), png('초록.png', 300, 200, (40, 170, 90, 255))]
TONE = wav('말소리.wav', 24000, [0.5 * math.sin(i * 0.2) for i in range(24000 * 4)])   # 4초짜리 소리


def ok(c, what, *more):
    assert c, (what, *more)
    print('  ok', what)


READY = "window.__potato && __potato.models && __potato.cost && __potato.gem && __potato.video && __potato.store"
LAB = "window.__poteLab = { editByText: true, dub: true, vsub: true }"   # 저장 공간은 건드리지 않아요
SETTINGS = "JSON.parse(localStorage.getItem('pote.settings') || '{}')"
# 흉내 제미나이: 받아쓰기(/interactions)는 STT에 적은 낱말을 word_info로 돌려주고, 글 모델(generateContent)은 번역·예전 방식 받아 적기에 답해요
MOCK = """(() => { window.SENT = []; window.STT = { status: 200, words: [], noSpk: false, net: false }; window.TR = { bad: false }; window.OLD = { items: [{ s: 0.5, e: 1.5, t: '예전 방식' }] };
  const J = (x, s = 200) => new Response(JSON.stringify(x), { status: s });
  window.fetch = async (u, o = {}) => { u = String(u); if (!u.includes('generativelanguage')) throw new TypeError('막음'); const b = o.body ? JSON.parse(o.body) : null; SENT.push({ u, b, m: o.method || 'GET', key: (o.headers || {})['x-goog-api-key'] });
    if (u.endsWith('/interactions')) {
      if (STT.net) throw new TypeError('Failed to fetch');
      if (STT.status !== 200) return J({ error: { message: 'models/gemini-transcribe-1 is not found' } }, STT.status);
      if (STT.noSpk && b.generation_config.transcription_config.mode.diarization_mode) return J({ error: { message: 'diarization_mode is not supported for this request' } }, 400);
      return J({ id: 'interactions/t1', status: 'completed', model: b.model, usage: { total_input_tokens: 100, total_output_tokens: 20 },
        steps: [{ type: 'model_output', content: [{ type: 'text', text: STT.words.map(w => w[0]).join(' '), annotations: STT.words.map(([t, s, e, spk]) => ({ type: 'word_info', text: t, speaker: spk || 'spk_1', start_offset: s + 's', end_offset: e + 's' })) }] }] });
    }
    const txt = b.contents[0].parts.at(-1).text || '';
    let out = JSON.stringify(OLD);
    if (/Translate these subtitle lines/.test(txt)) { const L = JSON.parse(txt.split('Lines:\\n')[1]); out = JSON.stringify({ items: TR.bad ? L.slice(1) : L.map(t => 'KO:' + t) }); }
    else if (b.generationConfig && b.generationConfig.responseModalities) { const c = document.createElement('canvas'); c.width = c.height = 8; return J({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: c.toDataURL('image/png').split(',')[1] } }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 1120, candidatesTokensDetails: [{ modality: 'IMAGE', tokenCount: 1120 }] } }); }
    return J({ candidates: [{ content: { parts: [{ text: out }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 50 } }); }; })()"""
AC = "__potato.video.vautocap"
SQ = "__potato.state.project.sequences[0]"
CAPS = "(%s.caps || []).map(c => [c.text, c.t0, c.dur])" % SQ


def boot(br, app=None):
    ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(20000); errs = []
    page.on('pageerror', lambda e: errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.add_init_script(LAB)
    if app:   # 설치판 흉내: 보안 저장소(가짜). 새로 고쳐도 남게 sessionStorage에 둬요. __vaultMode: ''(정상) | 'none'(리눅스처럼 없음) | 'store'(넣기 실패) | 'lose'(넣었는데 다시 읽으면 없음)
        page.add_init_script("""(() => { const S = () => JSON.parse(sessionStorage.getItem('__vault') || '{}'), W = o => sessionStorage.setItem('__vault', JSON.stringify(o)); window.__vaultCalls = [];
          window.__TAURI__ = { core: { invoke: async (cmd, a) => { window.__vaultCalls.push(cmd + ':' + a.id); const mode = sessionStorage.getItem('__vaultMode') || '';
            if (mode === 'none') throw 'none';
            if (mode === 'broken') throw 'store';
            if (cmd === 'r2_secret_set') { if (mode === 'store') throw 'store'; if (mode !== 'lose') { const o = S(); o[a.id] = a.value; W(o); } return null; }
            if (cmd === 'r2_secret_get') return S()[a.id] || null;
            if (cmd === 'r2_secret_del') { const o = S(); delete o[a.id]; W(o); return null; }
            throw new Error('no ' + cmd); } } }; })()""")
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function(READY)
    return page, errs


def reload(page):
    page.reload(); page.wait_for_function(READY); page.wait_for_timeout(300)


with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page, errs = boot(br)

    # ---- 9) 모델 표 하나: 요금 계산과 목록이 같은 표를 봐요 ----
    T = "__potato.models.table"
    c = lambda row, t=1798113600000: P(page, "r => __potato.cost.costOf(r)", {'t': t, **row})   # 2026-12-24
    near = lambda a, b, e=1e-9: a is not None and abs(a - b) < e
    ok(near(c({'model': 'gemini-nano-banana-3', 'in': 0, 'out': 1120, 'img': 1120}), 0.0336), '6) 나노 바나나 3: 1K 한 장 $0.0336 (나노 바나나 2는 $0.067)')
    ok(near(c({'model': 'gemini-3.1-flash-image', 'in': 0, 'out': 1120, 'img': 1120}), 1120 * 60e-6), '나노 바나나 2 요금도 그대로')
    ok(near(P(page, "__potato.cost.estEdit('gemini-nano-banana-3', '')"), (1120 * 1.5 + 1120 * 30) / 1e6), '6) 말로 그림 고치기의 예상 금액도 나노 바나나 3 요금으로')
    ok(near(c({'model': 'gemini-nano-banana-2.1', 'in': 1e6, 'out': 0}), 1.5), '나노 바나나 2.1도 요금표에 있어요')
    ok(near(c({'model': 'gemini-transcribe-1', 'in': 1500, 'out': 175}), 0.0031875) and near(P(page, "__potato.cost.estStt(60, 'gemini-transcribe-1', 0)"), 0.0031875), '8) 받아쓰기 1분 약 $0.0032 (소리 1초 25토큰)')
    ok(near(c({'model': 'gemini-helium', 'in': 1e6, 'out': 1e6}), 9), '새 글 모델 gemini-helium $1.5 / $7.5')
    ok(near(c({'model': 'gemini-3.8-flash', 'in': 1e6, 'out': 0}), 0.75) and near(c({'model': 'gemini-3.8-flash', 'in': 1e6, 'out': 0}, 1798891200000), 1.5), '3.8 Flash는 2027년 1월 1일부터 두 배 (그대로)')
    ok(near(c({'model': 'gemini-3.8-flash-tts', 'in': 0, 'out': 1e6}, 1798891200000), 18), '3.8 음성 모델도 1월 1일부터 두 배')
    ok(near(c({'model': 'gemini-4-argon', 'in': 1e6, 'out': 0}), 4), '끝난 아르곤도 예전 기록은 금액을 세요')
    ok(P(page, "__potato.cost.costOf({ model: 'gemini-없는-모델', in: 1, out: 1 })") is None, '모르는 모델은 여전히 모름')
    L = P(page, "u => __potato.models.table.modelsFor(u).map(m => m.id)", 'text')
    ok(L[0] == 'gemini-3.8-flash' and not {'gemini-4-argon', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-3.7-flash', 'gemini-3.5-flash'} & set(L) and 'gemini-helium' in L, '9) 글 모델 목록: 추천이 맨 위, 끝난 모델은 없어요', L)
    ok(P(page, "__potato.models.table.modelsFor('image').map(m => m.id)")[0] == 'gemini-nano-banana-3', '그림 모델 목록 맨 위는 나노 바나나 3')
    ok(P(page, "__potato.models.table.modelsFor('tts').map(m => m.id)") == ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'], '더빙 모델 목록')
    ok(P(page, "__potato.settings.defaults.imageModel") == 'gemini-nano-banana-3', '6) 새로 설치하면 그림 고치기 기본 모델은 나노 바나나 3')
    ok(P(page, "['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-4-argon'].map(m => [(__potato.models.table.goneOf(m) || {}).route, __potato.models.table.deadOf(m)])") == [['gemini-3.8-flash', None], ['gemini-3.5-flash-lite', None], ['gemini-4-carbon', None]], '끝난 2.5 Pro·2.5 Flash·아르곤은 구글이 다른 모델로 보내요 (구글 종료 안내 12-24 확인)')
    ok(near(c({'model': 'gemini-2.5-pro', 'in': 1e6, 'out': 0}), 0.75) and near(c({'model': 'gemini-2.5-pro', 'in': 1e6, 'out': 0}, 1795000000000), 1.25), '2.5 Pro는 12월 1일부터 3.8 Flash 요금, 그 전 기록은 예전 요금')
    ok(P(page, "__potato.models.api.STT_LANG.zh") == 'cmn-Hans-CN', '중국어 받아쓰기 언어 코드는 구글 언어표대로 cmn-Hans-CN')

    # ---- 6·7) 예전 설정 옮기기: 예전 판의 설정 그대로 다시 켜요 ----
    P(page, """(() => { const s = %s; Object.assign(s, { imageModel: 'gemini-3.1-flash-image', editByText: { text: '밤으로', model: 'gemini-3.1-flash-image' }, textModel: 'gemini-2.5-flash', dub: { model: 'gemini-3.8-flash-lite-tts' } }); delete s.modelMig; delete s.modelMoved;
      localStorage.setItem('pote.settings', JSON.stringify(s)); localStorage.setItem('poteVsCfg', JSON.stringify({ trModel: 'gemini-4-argon', readModel: 'gemini-3.8-flash', dst: 'ko' })); })()""" % SETTINGS)
    reload(page); page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('모델은 구글이 끝내서'))", timeout=5000); s = P(page, SETTINGS)
    ok(s['imageModel'] == 'gemini-nano-banana-3' and s['editByText']['model'] == 'gemini-nano-banana-3' and s['editByText']['text'] == '밤으로', '6) 예전 기본값(나노 바나나 2)을 쓰던 그림 고치기 설정은 나노 바나나 3으로', s.get('imageModel'), s.get('editByText'))
    ok(s['textModel'] == 'gemini-3.8-flash' and 'Gemini 2.5 Flash 모델은 구글이 끝내서' in toasts(page) and 'gemini-' not in toasts(page), '끝난 글 모델(2.5 Flash)은 추천 모델로 옮기고 한 번 알려요 (모델 이름으로, 검수 84)', s.get('textModel'), toasts(page))
    ok(s['dub']['model'] == 'gemini-3.8-flash-lite-tts', '쓰고 있는 더빙 모델은 그대로')
    vs = P(page, "JSON.parse(localStorage.getItem('poteVsCfg'))")
    ok(vs['trModel'] == 'gemini-3.8-flash' and vs['readModel'] == 'gemini-3.8-flash' and vs['dst'] == 'ko', '7) 영상 자막 번역의 끝난 아르곤 설정은 3.8 Flash로 (다른 설정은 그대로)', vs)
    note = P(page, "__potato.models.pick.noteOf('text', 'vsub.trModel', 'gemini-3.8-flash')")
    ok('Gemini 4 Argon' in note and '2026년 12월 15일' in note and 'gemini-' not in note, '7) 영상 자막 번역 창에 바꾼 까닭을 알려요 (모델 이름으로)', note)
    ok(P(page, "__potato.models.pick.noteOf('text', 'vsub.readModel', 'gemini-3.8-flash')") == '', '읽기 모델은 바꾸지 않았으니 알림도 없어요')
    # 한 번만: 그 뒤에 일부러 예전 모델을 고르면 그대로 둬요. 직접 적은 모델도 그대로
    P(page, "__potato.settings.set('imageModel', 'gemini-3.1-flash-image'); __potato.settings.set('editByText', { text: '', model: '내가-적은-모델' })")
    reload(page); s = P(page, SETTINGS)
    ok(s['imageModel'] == 'gemini-3.1-flash-image' and s['editByText']['model'] == '내가-적은-모델', '6) 옮긴 뒤에 고른 모델·직접 적은 모델은 다시 켜도 그대로', s.get('imageModel'), s.get('editByText'))
    P(page, "localStorage.setItem('poteVsCfg', JSON.stringify({ ...JSON.parse(localStorage.getItem('poteVsCfg')), trModel: 'gemini-4-argon' }))"); reload(page)
    ok(P(page, "JSON.parse(localStorage.getItem('poteVsCfg')).trModel") == 'gemini-4-argon', '7) 옮긴 뒤 일부러 다시 적은 아르곤은 그대로 (알림만)')
    P(page, "localStorage.setItem('poteVsCfg', JSON.stringify({ ...JSON.parse(localStorage.getItem('poteVsCfg')), trModel: 'gemini-3.8-flash' }))"); reload(page)
    # 새로 설치한 사람이 나노 바나나 2를 고르면 다음에 켜도 그대로예요 (처음 켤 때 칸을 봤다고 적어 둬요)
    ok(P(page, SETTINGS)['modelMig'].get('editByText') is not None, '처음 켤 때 모든 칸을 봤다고 적어요')

    # ---- 7) 실험실 설명 ----
    P(page, "__potato.run('app.settings')"); page.click('.set-tab >> text=실험실'); lab = page.locator('.lab-item:has-text("영상 자막 번역")').inner_text()
    ok('자막 글자를 읽어' in lab and '말소리는 듣지 않아요' in lab and 'SRT' in lab, '7) 실험실: 화면에 박힌 자막 글자를 읽어 번역한다고 적어요', lab)

    # ---- 9) 설정 > AI와 API: 글 모델 고르기 ----
    page.click('.set-tab >> text=AI와 API'); SEL = '.dlg select[aria-label="글 모델"]'
    opts = page.locator(SEL + ' option').all_inner_texts()
    ok(opts[0].startswith('Gemini 3.8 Flash (추천)') and '대사 20줄 번역 약' in opts[0] and opts[0].endswith('원') and opts[-1] == '직접 입력…', '9) 글 모델은 요금이 보이는 목록이에요 (추천이 맨 위, 끝에 직접 입력)', opts)
    ok(not [o for o in opts if 'Argon' in o or '2.5 Flash (' in o or o.startswith('Gemini 2.5 Pro')], '끝난 모델은 목록에 없어요', opts)
    ok(not page.locator('.dlg input[aria-label="글 모델"]').is_visible() and page.input_value('.dlg input[aria-label="글 모델"]') == 'gemini-3.8-flash', '목록에서 고르면 이름 칸은 숨어 있어요')
    page.select_option(SEL, 'gemini-helium'); ok(P(page, "__potato.settings.get('textModel')") == 'gemini-helium', '목록에서 고르면 바로 설정에')
    page.select_option(SEL, '__custom'); ok(page.locator('.dlg input[aria-label="글 모델"]').is_visible(), "'직접 입력…'을 고르면 이름 칸이 보여요")
    page.fill('.dlg input[aria-label="글 모델"]', '내-글-모델'); ok(P(page, "__potato.settings.get('textModel')") == '내-글-모델' and '요금표에 없는 이름' in page.locator('.dlg .model-note').inner_text(), '직접 적은 이름은 그대로 쓰고, 요금표에 없으면 알려요')
    # 다시 열면 직접 적은 이름이 그대로 보여요
    page.click('.set-tab >> text=화면'); page.click('.set-tab >> text=AI와 API')
    ok(page.input_value(SEL) == '__custom' and page.input_value('.dlg input[aria-label="글 모델"]') == '내-글-모델', '다시 열어도 직접 적은 이름이 보여요')
    # 끝났지만 구글이 다른 모델로 보내 주는 모델(2.5 Pro·아르곤)을 일부러 적으면 그대로 두고 알려요 (저장돼 있던 것은 켤 때 한 번 옮겨요: 위 6·7)
    P(page, "__potato.settings.set('textModel', 'gemini-2.5-pro')"); page.click('.set-tab >> text=화면'); page.click('.set-tab >> text=AI와 API')
    n = page.locator('.dlg .model-note').inner_text()
    ok(P(page, "__potato.settings.get('textModel')") == 'gemini-2.5-pro' and '12월 1일에 끝냈어요' in n and 'Gemini 3.8 Flash 모델로 대신 보내고' in n and '요청이 되지 않아요' not in n and 'gemini-' not in n, '9) 끝난 2.5 Pro는 구글이 3.8 Flash로 보낸다고 알려요', n)
    P(page, "__potato.settings.set('textModel', 'gemini-4-argon')"); page.click('.set-tab >> text=화면'); page.click('.set-tab >> text=AI와 API')
    n = page.locator('.dlg .model-note').inner_text()
    ok(P(page, "__potato.settings.get('textModel')") == 'gemini-4-argon' and 'Gemini 4 Carbon 모델로 대신 보내고' in n, '구글이 다른 모델로 보내는 모델은 그대로 두고 알려요', n)
    ok('이 브라우저(크롬 등) 안에 저장' in page.locator('.dlg .key-place').inner_text(), '10) HTML판: 키는 예전처럼 브라우저 저장 공간에 둔다고 알려요')
    P(page, "__potato.settings.set('textModel', 'gemini-3.8-flash')"); page.keyboard.press('Escape')

    # ---- 6·9) 말로 그림 고치기 창 ----
    P(page, MOCK); P(page, "__potato.settings.set('apiKey', 'k'); __potato.settings.set('krw', 1000); __potato.settings.set('imageModel', 'gemini-nano-banana-3'); __potato.settings.set('editByText', { text: '', model: 'gemini-nano-banana-3' })")
    P(page, "__potato.store.newCanvas('그림판', 320, 240); __potato.store.commit('시험: 그림판'); __potato.settings.set('room', 'image'); __potato.emit(); __potato.run('ai.editByText')"); page.wait_for_selector('.dlg[aria-label="말로 그림 고치기"]')
    G = '.dlg select[aria-label="그림 모델"]'; gopts = page.locator(G + ' option').all_inner_texts()
    ok(gopts[0] == '나노 바나나 3 (추천) · 보통 크기 그림 한 장 약 35원' and any(o.startswith('나노 바나나 2 (예전 기본 모델) · 보통 크기 그림 한 장 약 68원') for o in gopts), '6·9) 그림 모델 목록에 요금이 보여요', gopts)
    ok('예상 금액 약 35원' in page.locator('.dlg .api-est').inner_text(), '6) 예상 금액은 나노 바나나 3 요금으로')
    page.select_option(G, 'gemini-3-pro-image'); ok('예상 금액 약 137원' in page.locator('.dlg .api-est').inner_text(), '다른 모델을 고르면 금액도 바뀌어요', page.locator('.dlg .api-est').inner_text())
    page.select_option(G, 'gemini-nano-banana-3'); page.fill('.dlg textarea', '밤으로'); page.click('.dlg button:has-text("고치기")')
    page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('고친 그림을 새 레이어로'))")
    last = [x for x in P(page, "SENT") if 'generateContent' in x['u']][-1]
    ok(last['u'].endswith('/models/gemini-nano-banana-3:generateContent') and last['b']['generationConfig']['responseModalities'] == ['TEXT', 'IMAGE'], '6) 고치기 요청은 나노 바나나 3으로 (예전과 같은 모양)', last['u'])
    ok('방금 쓴 금액 약 35원' in toasts(page), '끝나면 쓴 금액도 나노 바나나 3 요금으로', toasts(page)); hush(page)
    ok(P(page, "__potato.settings.get('editByText').model") == 'gemini-nano-banana-3', '고른 모델은 예전처럼 고칠 때 남아요')

    # ---- 9) 더빙 모델 고르기 ----
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room'); page.click('.zone-tab >> text=더빙'); page.wait_for_selector('.zone-body select[aria-label="모델"]')
    dopts = page.locator('.zone-body select[aria-label="모델"] option').all_inner_texts()
    ok(len(dopts) == 3 and dopts[0].startswith('3.8 Flash 음성 (추천) · 목소리 1분 약') and dopts[1].startswith('3.8 Flash-Lite 음성') and dopts[2] == '직접 입력…', '9) 더빙 모델 목록에도 요금이 보여요', dopts)
    ok(page.input_value('.zone-body select[aria-label="모델"]') == 'gemini-3.8-flash-lite-tts', '쓰던 더빙 모델이 골라져 있어요')
    # 영상 자막 번역의 목록(글로 만드는 창): 끝난 아르곤은 '직접 입력: …'으로만
    h = P(page, "__potato.models.pick.optionsHtml('text', 'gemini-4-argon', s => s)")
    ok('value="gemini-4-argon"' not in h and '직접 입력: gemini-4-argon' in h and 'Gemini 3.8 Flash (추천)' in h, '7·9) 영상 자막 번역 목록에도 끝난 모델은 없어요')

    # 영상 자막 번역 창 (영상을 넣어야 모델 칸이 나와요): 요금이 보이는 목록, 바꾼 까닭, 직접 입력
    P(page, """(async () => { const fr = Array.from({ length: 12 }, (_, i) => { const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#246'; g.fillRect(0, 0, 160, 90); g.fillStyle = '#fff'; g.fillRect(20, 70, 120, 10); return c; });
      const b = await __potato.enc.encodeFrames(fr, 'mp4', { fps: 12 }); let s = ''; for (const x of new Uint8Array(await b.arrayBuffer())) s += String.fromCharCode(x); window.__mp4 = btoa(s); })()""")
    mp4 = os.path.join(D, '자막.mp4'); open(mp4, 'wb').write(base64.b64decode(P(page, "__mp4")))
    P(page, "__potato.run('ai.vsub')"); page.wait_for_selector('#vsStudio:not([hidden])'); page.set_input_files('#vsFile', mp4); TR = '#vsLeft select[data-f="trModel"]'; page.wait_for_selector(TR)
    tro = page.locator(TR + ' option').all_inner_texts()
    ok(page.input_value(TR) == 'gemini-3.8-flash' and page.input_value('#vsLeft select[data-f="readModel"]') == 'gemini-3.8-flash' and tro[0].startswith('Gemini 3.8 Flash (추천) · 대사 20줄 번역 약') and not [o for o in tro if 'Argon' in o] and tro[-1] == '직접 입력…', '7·9) 영상 자막 번역: 기본 번역 모델은 3.8 Flash, 목록에 요금이 보이고 아르곤은 없어요', tro)
    ok('Gemini 4 Argon' in page.locator('#vsLeft .vs-mnote').inner_text() and '아르곤이 더 자연스러워요' not in page.locator('#vsLeft').inner_text(), '7) 바꾼 까닭을 창에서 알려요')
    page.select_option(TR, 'gemini-4-carbon'); page.wait_for_function("JSON.parse(localStorage.getItem('poteVsCfg')).trModel === 'gemini-4-carbon'")
    ok(not page.locator('#vsLeft .vs-mnote').count(), '다른 모델을 고르면 바꾼 까닭 알림은 사라져요')
    page.select_option(TR, '__custom'); page.wait_for_selector('.dlg[aria-label="모델 이름 직접 입력"]'); page.fill('.dlg[aria-label="모델 이름 직접 입력"] input', 'my-tr-model'); page.keyboard.press('Enter')
    page.wait_for_function("JSON.parse(localStorage.getItem('poteVsCfg')).trModel === 'my-tr-model'")
    ok(page.input_value(TR) == '__custom' and '직접 입력: my-tr-model' in page.locator(TR).inner_text() and '요금표에 없는 이름' in page.locator('#vsLeft').inner_text(), "목록에 없는 모델은 '직접 입력…'으로 적어요")
    P(page, "localStorage.setItem('poteVsCfg', JSON.stringify({ ...JSON.parse(localStorage.getItem('poteVsCfg')), trModel: 'gemini-3.8-flash' }))")
    page.click('#vsStudio [data-v="close"]'); page.wait_for_selector('#vsStudio', state='hidden')

    # ---- 8) 자동 자막: 받아쓰기 전용 모델 ----
    cu = lambda w, off=0, ln=99, lang='': P(page, "a => %s.cuesOf(...a)" % AC, [w, off, ln, lang])
    W = lambda *ws: [{'t': t, 's': s, 'e': e, 'spk': (k[0] if k else 'spk_1')} for t, s, e, *k in ws]
    r = cu(W(('안녕하세요.', .2, .8), ('오늘', 1.0, 1.3), ('날씨가', 1.35, 1.7), ('좋네요', 1.75, 2.2), ('네', 3.0, 3.2, 'spk_2'), ('맞아요', 3.25, 3.6, 'spk_2')), 0, 4)
    ok(r == [{'t0': 0.2, 't1': 2.5, 'text': '안녕하세요.\n오늘 날씨가 좋네요'}, {'t0': 3.0, 't1': 3.9, 'text': '네 맞아요'}], '8) 낱말 시각으로 나눠요: 쉬면 나누고, 한 줄 16자를 넘으면 두 줄로, 끝나고 0.3초 더', r)
    r = cu(W(('응', 1.0, 1.1), ('아니', 1.15, 1.3, 'spk_2')), 10, 9)
    ok([x['text'] for x in r] == ['응', '아니'] and r[0]['t1'] <= r[1]['t0'] and r[0]['t0'] == 11, '말하는 사람이 바뀌면 나누고, 앞 자막은 다음 자막과 겹치지 않아요', r)
    r = cu(W(('짧게', 0.0, 0.2)), 0, 9)
    ok(r[0]['t1'] == 0.8, '아주 짧은 말도 0.8초는 보여 줘요', r)
    long = W(*[('가나다라', i * 0.4, i * 0.4 + 0.35) for i in range(30)]); r = cu(long, 0, 99)
    ok(all(len(x['text'].replace('\n', ' ')) <= 32 and x['text'].count('\n') <= 1 and x['t1'] - x['t0'] <= 7.0001 for x in r) and len(r) >= 4 and all(r[i]['t1'] <= r[i + 1]['t0'] for i in range(len(r) - 1)), '쉬지 않고 길게 말해도 두 줄(32자)·7초를 넘지 않게 나눠요', r)
    r = cu(W(('今日は', .1, .5), ('いい', .55, .7), ('天気', .75, 1.0), ('ですね', 1.05, 1.4), ('。', 1.4, 1.4)), 0, 9)
    ok(r[0]['text'] == '今日はいい天気ですね。', '일본어는 낱말 사이를 띄우지 않아요', r)
    r = cu(W(('Hello,', 0, .3), ('world', .35, .6), ('!', .6, .6), ('How', .7, .8), ('are', .85, .9), ('you?', .95, 1.2)), 0, 9)
    ok(r[0]['text'] == 'Hello, world! How are you?', '영어는 띄우고 문장 부호는 붙여요', r)
    sr = P(page, """__potato.models.api.sttRead({ candidates: [{ content: { parts: [{ audioTranscription: { speakerLabel: 'spk_2', words: [{ word: '네', startOffset: '1.5s', endOffset: '1.75s' }] } }] } }] })""")
    ok(sr['words'] == [{'t': '네', 's': 1.5, 'e': 1.75, 'spk': 'spk_2', 'lang': ''}], 'generateContent 모양의 받아쓰기 답도 읽어요', sr)

    # 영상 작업실에 소리를 넣고 자동 자막
    with page.expect_file_chooser() as fc: page.click('[aria-label="그림 넣기"]')
    fc.value.set_files(PICS); page.wait_for_function("__potato.state.project.media.length >= 2")
    page.click('.media >> nth=0'); page.click('.media >> nth=1', modifiers=['Shift']); page.click('.vid-bar >> text=고른 그림 넣기'); page.wait_for_function(SQ + ".scenes.length === 2")
    with page.expect_file_chooser() as fc: P(page, "__potato.run('video.audio')")
    fc.value.set_files(TONE); page.wait_for_function("(%s.audios || []).length === 1" % SQ); hush(page)
    P(page, "__potato.api.retry.waits = [10, 10, 10]; %s.sttUse(true)" % AC)
    P(page, "STT.words = [['안녕하세요.', 0.2, 0.8], ['오늘', 1.0, 1.3], ['날씨가', 1.35, 1.7], ['좋네요', 1.75, 2.2], ['네', 3.0, 3.2, 'spk_2'], ['맞아요', 3.25, 3.6, 'spk_2']]; SENT.length = 0")
    n = P(page, AC + ".autoCaps({ t0: 0, t1: 4, src: 'ko' })")
    caps = P(page, CAPS); s0 = P(page, "SENT[0]"); b = s0['b']; tc = b['generation_config']['transcription_config']
    ok(n == 2 and caps == [['안녕하세요.\n오늘 날씨가 좋네요', 0.2, 2.3], ['네 맞아요', 3, 0.9]], '8) 받아쓰기 모델의 낱말 시각대로 자막을 넣어요', n, caps)
    ok(s0['u'].endswith('/v1beta/interactions') and s0['m'] == 'POST' and b['model'] == 'gemini-transcribe-1' and s0['key'] == 'k' and len(P(page, "SENT")) == 1, '받아쓰기 모델에 한 번 보내요 (Interactions API)', s0['u'])
    ok(b['input'][0]['type'] == 'audio' and b['input'][0]['mime_type'] == 'audio/wav' and P(page, "atob(SENT[0].b.input[0].data).slice(0, 4) + atob(SENT[0].b.input[0].data).slice(8, 12)") == 'RIFFWAVE', '보내는 것은 소리(WAV)뿐이에요')
    ok(tc['language_codes'] == ['ko-KR'] and tc['mode'] == {'type': 'verbatim', 'timestamp_granularities': ['word'], 'diarization_mode': 'speaker'}, '낱말 시각과 말하는 사람 나누기를 달라고 해요', tc)
    ok(sorted(x['type'] for x in b['safety_settings']) == sorted(['hate_speech', 'dangerous_content', 'harassment', 'sexually_explicit', 'jailbreak']) and all(x['threshold'] == 'off' for x in b['safety_settings']), '안전 설정은 다른 요청처럼 모두 꺼요')
    ok('받아쓰기 전용 모델(Gemini Transcribe 1)로 낱말마다 시각을 맞췄어요' in toasts(page) and '자막 2개를 넣었어요' in toasts(page), '8) 어느 쪽으로 했는지 한 줄로 알려요', toasts(page))
    u = P(page, "JSON.parse(localStorage.getItem('pote.usage'))[0]")
    ok(u['model'] == 'gemini-transcribe-1' and u['in'] == 100 and u['out'] == 20, '받아쓰기 요금도 사용 기록에 (모델 gemini-transcribe-1)', u)
    undo(page); ok(P(page, CAPS) == [], '되돌리기 한 번이면 모두 사라져요'); hush(page)
    # 말하는 언어를 모르면 비워 보내요 (알아서 알아내기)
    P(page, "SENT.length = 0"); P(page, AC + ".autoCaps({ t0: 0, t1: 4 })")
    ok('language_codes' not in P(page, "SENT[0].b.generation_config.transcription_config"), '자동으로 알아내기면 언어를 적지 않아요'); undo(page); hush(page)
    # 번역: 받아쓰기 모델로 시각을 맞추고, 글만 글 모델로 번역해요
    P(page, "STT.words = [['今日は', 0.1, 0.5], ['いい', 0.55, 0.7], ['天気', 0.75, 1.0], ['ですね', 1.05, 1.4], ['うん', 2.5, 2.8, 'spk_2']]; SENT.length = 0")
    n = P(page, AC + ".autoCaps({ t0: 0, t1: 4, src: 'ja', dst: 'ko' })"); caps = P(page, CAPS); S = P(page, "SENT")
    ok(n == 2 and [c[0] for c in caps] == ['KO:今日はいい天気ですね', 'KO:うん'] and caps[0][1] == 0.1 and caps[1][1] == 2.5, '8) 번역할 때도 시각은 받아쓰기 모델의 것', caps)
    ok(S[0]['b']['generation_config']['transcription_config']['language_codes'] == ['ja-JP'] and S[1]['u'].endswith('/models/gemini-3.8-flash:generateContent') and 'into natural Korean' in S[1]['b']['contents'][0]['parts'][0]['text'] and len(S) == 2, '번역은 글 모델에 한 번', [x['u'] for x in S])
    ok('번역은 Gemini 3.8 Flash 모델이 했어요' in toasts(page), '번역한 모델도 알려요', toasts(page)); undo(page); hush(page)
    # 말하는 사람 나누기를 받지 않으면 그것만 빼고 다시 보내요
    P(page, "STT.noSpk = true; STT.words = [['좋아', 0.5, 0.9]]; SENT.length = 0"); n = P(page, AC + ".autoCaps({ t0: 0, t1: 4, src: 'ko' })"); S = P(page, "SENT")
    ok(n == 1 and len(S) == 2 and 'diarization_mode' not in S[1]['b']['generation_config']['transcription_config']['mode'] and S[1]['b']['generation_config']['transcription_config']['mode']['timestamp_granularities'] == ['word'], '사람 나누기를 거절하면 낱말 시각만 달라고 다시 보내요', len(S))
    undo(page); P(page, "STT.noSpk = false"); hush(page)
    # 번역 줄 수가 맞지 않으면 예전 방식으로 물러나요 (받아쓰기 모델은 다음에 또 써요)
    P(page, "TR.bad = true; STT.words = [['今日は', 0.1, 0.5], ['うん', 2.5, 2.8]]; SENT.length = 0"); n = P(page, AC + ".autoCaps({ t0: 0, t1: 4, src: 'ja', dst: 'ko' })"); S = P(page, "SENT")
    ok(n == 1 and P(page, CAPS)[0][0] == '예전 방식' and 'Transcribe the speech' in S[-1]['b']['contents'][0]['parts'][1]['text'], '번역이 어긋나면 예전 방식으로 다시 해요', [x['u'] for x in S])
    ok('받아쓰기 전용 모델을 쓸 수 없었어요. 번역한 줄 수가 맞지 않았어요. 그래서 예전 방식인 Gemini 3.8 Flash 모델로 받아 적었어요' in toasts(page), '예전 방식으로 했다고 한 줄로 알려요', toasts(page))
    undo(page); P(page, "TR.bad = false"); hush(page)
    # 이 키로 받아쓰기 모델을 못 쓰면(404) 예전 방식으로, 그 뒤로는 바로 예전 방식
    P(page, "STT.status = 404; SENT.length = 0"); n = P(page, AC + ".autoCaps({ t0: 0, t1: 4, src: 'ko' })"); S = P(page, "SENT")
    ok(n == 1 and len(S) == 2 and S[0]['u'].endswith('/interactions') and S[1]['u'].endswith('/models/gemini-3.8-flash:generateContent') and S[1]['b']['contents'][0]['parts'][0]['inlineData']['mimeType'] == 'audio/wav', '8) 받아쓰기 모델이 없으면 예전 방식(글 모델에 소리)으로 물러나요', [x['u'] for x in S])
    ok('받아쓰기 전용 모델을 쓸 수 없었어요. 이 키에서 그 모델을 찾지 못했어요. 그래서 예전 방식' in toasts(page), '왜 예전 방식인지 알려요', toasts(page))
    ok(len(P(page, "JSON.parse(localStorage.getItem('pote.errlog') || '[]').filter(r => r.where === '자동 자막')")) >= 1, '물러난 까닭은 오류 기록에 남아요')
    undo(page); P(page, "SENT.length = 0"); hush(page); P(page, AC + ".autoCaps({ t0: 0, t1: 4, src: 'ko' })")
    ok(not [x for x in P(page, "SENT") if x['u'].endswith('/interactions')], '이번에 켠 동안은 못 쓰는 받아쓰기 모델에 다시 보내지 않아요')
    undo(page); hush(page)
    P(page, "__potato.run('video.autoCap')"); page.wait_for_selector('.dlg >> text=자동 자막')
    ok('받아쓰기 모델이 안 돼서' in page.locator('.dlg').inner_text(), '창의 예상 금액에도 예전 방식으로 한다고 적어요'); page.keyboard.press('Escape')
    P(page, AC + ".sttUse(true); STT.status = 200")
    P(page, "__potato.run('video.autoCap')"); page.wait_for_selector('.dlg >> text=자동 자막'); t = page.locator('.dlg').inner_text()
    ok('받아쓰기 Gemini Transcribe 1' in t and '예상 금액 약' in t, '창의 예상 금액은 받아쓰기 모델 요금으로', t); page.keyboard.press('Escape')
    # 인터넷이 끊기면 예전 방식도 안 되니 바로 알려요
    P(page, "STT.net = true; SENT.length = 0"); hush(page); n = P(page, AC + ".autoCaps({ t0: 0, t1: 4, src: 'ko' })")
    ok(n == 0 and not [x for x in P(page, "SENT") if 'generateContent' in x['u']] and '인터넷에 연결하지 못했어요' in toasts(page), '인터넷이 끊기면 물러나지 않고 알려요', toasts(page))
    P(page, "STT.net = false")
    # 오류 기록에는 키처럼 보이는 글자가 남지 않아요
    P(page, "(() => { const k = 'AIzaSyD' + 'x'.repeat(32); __potato.toastErr('시험 오류 ' + k); })()")
    ok('AIzaSy' not in P(page, "localStorage.getItem('pote.errlog')"), '10) 오류 기록에 키가 남지 않아요')
    assert not errs, errs
    page.context.close()

    # ---- 10) 설치판: 키를 보안 저장소에 ----
    page, errs = boot(br, app=True)
    K1 = 'AIzaSyOLD' + 'a' * 30
    ok(P(page, "__potato.models.key.keyPlace().where") == 'os' and P(page, "__potato.models.key.geminiKey()") == '', '10) 설치판: 보안 저장소를 써요 (아직 키 없음)')
    # 예전 판이 설정에 둔 키 (설정 파일에 그대로)
    P(page, "k => { const s = %s; s.apiKey = k; localStorage.setItem('pote.settings', JSON.stringify(s)); }" % SETTINGS, K1); reload(page)
    ok(P(page, SETTINGS)['apiKey'] == '' and json.loads(P(page, "sessionStorage.getItem('__vault')"))['gemini-key'] == K1 and P(page, "__potato.models.key.geminiKey()") == K1, '10) 예전 키는 보안 저장소에 넣고 다시 읽은 뒤 설정에서 지워요')
    calls = P(page, "__vaultCalls.join()")
    ok(calls == 'r2_secret_get:gemini-key,r2_secret_set:gemini-key,r2_secret_get:gemini-key', '넣은 뒤 다시 읽어 봐요', calls)
    P(page, MOCK); P(page, "__vaultCalls.length = 0"); P(page, "(async () => { for (let i = 0; i < 3; i++) await __potato.api.generate('write', 'gemini-3.8-flash', { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }); })()")
    ok([x['key'] for x in P(page, "SENT")] == [K1] * 3 and P(page, "__vaultCalls.length") == 0, '10) 요청은 보안 저장소의 키로, 한 번 읽은 키는 메모리에서 (요청마다 열지 않아요)')
    P(page, "localStorage.removeItem('pote.usage'); localStorage.removeItem('pote.usageOld')"); reload(page)
    ok(P(page, SETTINGS)['apiKey'] == '' and P(page, "__potato.models.key.geminiKey()") == K1 and P(page, "__vaultCalls.join()") == 'r2_secret_get:gemini-key', '다시 켜면 보안 저장소에서 한 번만 읽어요')
    page.wait_for_function("((document.querySelector('.st-api') || {}).textContent || '').startsWith('API')", timeout=5000)
    ok(True, '키가 보안 저장소에만 있어도 상태 줄에 API 금액 칸이 보여요')
    P(page, "__potato.run('app.settings')"); page.click('.set-tab >> text=AI와 API')
    ok('보안 저장소' in page.locator('.dlg .key-place').inner_text() and page.input_value('.dlg input[aria-label="API 키"]') == K1, '10) 키 칸 아래에 보안 저장소에 두었다고 알려요')
    K2 = 'AIzaSyNEW' + 'b' * 30
    page.fill('.dlg input[aria-label="API 키"]', K2); page.keyboard.press('Tab'); page.wait_for_function("k => JSON.parse(sessionStorage.getItem('__vault') || '{}')['gemini-key'] === k", arg=K2)
    ok(P(page, SETTINGS)['apiKey'] == '' and P(page, "__potato.models.key.geminiKey()") == K2, '키 칸에서 바꾼 키도 보안 저장소에만')
    page.keyboard.press('Escape')
    # 다른 곳이 설정에 키를 적어도 곧 보안 저장소로 옮겨요
    P(page, "__potato.settings.set('apiKey', 'AIzaSyOTHER' + 'c'.repeat(28))"); page.wait_for_function("JSON.parse(localStorage.getItem('pote.settings')).apiKey === ''")
    ok(P(page, "__potato.models.key.geminiKey()").startswith('AIzaSyOTHER'), '설정에 새로 적힌 키도 보안 저장소로 옮겨요')
    # 오류 기록·내보내는 기록에 키가 없어요
    P(page, "(() => { __potato.toastErr('키 ' + __potato.models.key.geminiKey() + ' 가 틀렸어요'); })()")
    ok(__import__('re').search('AIzaSy', P(page, "localStorage.getItem('pote.errlog') || ''")) is None, '오류 기록에 키가 남지 않아요')
    ok('AIzaSy' not in P(page, "JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])))"), '이 컴퓨터의 저장 공간(설정·기록) 어디에도 키가 없어요')
    # 보안 저장소에 넣지 못하면(넣었는데 다시 읽으면 없음) 키를 잃지 않게 설정에 그대로 둬요
    P(page, "sessionStorage.setItem('__vault', '{}'); sessionStorage.setItem('__vaultMode', 'lose'); const s = %s; s.apiKey = 'AIzaSyKEEP' + 'd'.repeat(29); localStorage.setItem('pote.settings', JSON.stringify(s))" % SETTINGS); reload(page)
    ok(P(page, SETTINGS)['apiKey'].startswith('AIzaSyKEEP') and P(page, "__potato.models.key.geminiKey()").startswith('AIzaSyKEEP') and P(page, "__potato.models.key.keyPlace().why") == 'store', '10) 다시 읽어 같지 않으면 설정에서 지우지 않아요')
    P(page, "__potato.run('app.settings')"); page.click('.set-tab >> text=AI와 API')
    ok('넣지 못해서' in page.locator('.dlg .key-place').inner_text(), '그 사실을 키 칸 아래에 알려요'); page.keyboard.press('Escape')
    # 리눅스처럼 보안 저장소가 없으면 예전처럼 설정에
    P(page, "sessionStorage.setItem('__vaultMode', 'none')"); reload(page)
    ok(P(page, "__potato.models.key.keyPlace()") == {'where': 'plain', 'why': 'none'} and P(page, "__potato.models.key.geminiKey()").startswith('AIzaSyKEEP'), '10) 보안 저장소가 없는 PC는 예전처럼 설정의 키를 써요')
    P(page, "__potato.run('app.settings')"); page.click('.set-tab >> text=AI와 API')
    ok('보안 저장소가 없어서' in page.locator('.dlg .key-place').inner_text(), '그 사실을 쉬운 말로 알려요')
    page.keyboard.press('Escape')
    # 보안 저장소를 열지 못하면(설정에도 키가 없음) '넣지 못해서 설정에 저장했어요'가 아니라 '열지 못했어요'라고 알려요
    P(page, "sessionStorage.setItem('__vaultMode', 'broken'); const s = %s; s.apiKey = ''; localStorage.setItem('pote.settings', JSON.stringify(s))" % SETTINGS); reload(page)
    ok(P(page, "__potato.models.key.keyPlace()") == {'where': 'plain', 'why': 'read'} and P(page, "__potato.models.key.geminiKey()") == '', '10) 보안 저장소를 열지 못하면 읽지 못한 것으로 알아요')
    P(page, "__potato.run('app.settings')"); page.click('.set-tab >> text=AI와 API'); kn = page.locator('.dlg .key-place').inner_text()
    ok('열지 못했어요' in kn and '저장했어요' not in kn, '그때는 열지 못했다고 쉬운 말로 알려요', kn)
    page.keyboard.press('Escape'); P(page, "sessionStorage.setItem('__vaultMode', 'none')"); reload(page)
    P(page, "__potato.run('app.settings')"); page.click('.set-tab >> text=AI와 API')
    page.fill('.dlg input[aria-label="API 키"]', 'AIzaSyPLAIN' + 'e' * 28); page.keyboard.press('Tab'); page.wait_for_function("JSON.parse(localStorage.getItem('pote.settings')).apiKey.startsWith('AIzaSyPLAIN')")
    ok(True, '보안 저장소가 없으면 키 칸의 키는 설정에 저장해요'); page.keyboard.press('Escape')
    assert not errs, errs
    br.close()
print('통과')
