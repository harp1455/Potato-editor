# AI 영상 (제미나이 Omni 1.2) 시험 (흉내 응답만 써요. 진짜 유료 API는 부르지 않아요):
#   만드는 방식 4가지의 요청 모양(그림·글 차례, 길이·화질·비율, 참고 그림 역할 문장, 대사·소리 글), 방식마다 길이 맞추기,
#   화질·길이별 예상 금액, 말로 고치기·이어 만들기·고화질로 완성하기(previous_interaction_id), 판(v2, v3) 저장, 30초 이어 만들기 끝,
#   기록이 사라졌을 때의 안내와 '같은 설정으로 새로 만들기', 1.1 → 1.2 설정 옮기기, 영상 작업실 '앞뒤 장면 잇기'
import os, struct, sys, tempfile, zlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
D = tempfile.mkdtemp()
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
def png(name, w, h, col):
    rows = b''.join(b'\x00' + bytes(col) * w for _ in range(h)); p = os.path.join(D, name)
    open(p, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')); return p
PICS = [png('첫장면.png', 320, 180, (90, 140, 200, 255)), png('끝장면.png', 320, 180, (200, 120, 60, 255))]
P = lambda page, js: page.evaluate(js)
shot = lambda page, n: SHOTS and page.screenshot(path=os.path.join(SHOTS, n + '.png'))
toasts = lambda page: ' '.join(page.locator('.toast').all_inner_texts())
def hush(page): P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
SETR = "(([sel, v]) => { const e = document.querySelector(sel); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); return e.value; })"
VIDS = "__potato.state.project.videos"
M12 = 'gemini-omni-1.2-flash'

# 흉내 서버: 요청을 모두 적어 두고, 바로 다 된 영상(진짜 MP4)을 돌려줘요. __gone에 적은 대화 번호로 이어서 고치면 404
MOCK = """(() => { window.__sent = []; window.__n = 0; window.__gone = ''; __potato.settings.set('apiKey', 'k');
  const ok = o => new Response(JSON.stringify(o), { status: 200 }), no = (s, m) => new Response(JSON.stringify({ error: { message: m } }), { status: s });
  window.fetch = async (u, o = {}) => {
    u = String(u); const b = o.body ? JSON.parse(o.body) : null; __sent.push({ u, m: o.method || 'GET', b });
    if (!b) return no(500, 'no polling expected');
    if (b.previous_interaction_id && b.previous_interaction_id === __gone) return no(404, 'Interaction ' + __gone + ' not found or expired.');
    const id = 'i' + (++__n);
    return ok({ id, status: 'completed', model: b.model, usage: { total_input_tokens: 2000, total_output_tokens: 5792 }, steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: window.__mp4 }] }] });
  }; })()"""
MP4 = """(async () => { const fr = Array.from({ length: 24 }, (_, i) => { const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#246'; g.fillRect(0, 0, 160, 90); g.fillStyle = '#fc3'; g.fillRect(i * 4, 30, 30, 30); return c; });
  const b = await __potato.enc.encodeFrames(fr, 'mp4', { fps: 24 }); let s = ''; for (const x of new Uint8Array(await b.arrayBuffer())) s += String.fromCharCode(x); window.__mp4 = btoa(s); return s.length; })()"""
last = lambda page: P(page, "__sent.filter(s => s.b).at(-1).b")
def open_vid(page):
    P(page, "__potato.run('ai.video')"); page.wait_for_selector('.dlg[aria-label="AI 영상"] .aiv-form')
def wait_videos(page, n): page.wait_for_function("(%s || []).length === %d && !document.querySelector('.aiv-item.run')" % (VIDS, n), timeout=30000)
def mode(page, m): page.click('.aiv-mode[data-mode="%s"]' % m); page.wait_for_selector('.aiv-mode.on[data-mode="%s"]' % m)
def make(page): page.click('.aiv-form button:has-text("영상 만들기")')
def item(page, vid): return '.aiv-item[data-vid="%s"]' % vid
def openItem(page, vid):
    if page.locator(item(page, vid) + '.on').count() == 0: page.click(item(page, vid) + ' .aiv-name')
    page.wait_for_selector(item(page, vid) + '.on')

LAB_ON = "(() => { const k = 'pote.settings', s = JSON.parse(localStorage.getItem(k) || '{}'); s.lab = { omni: true, dub: true, vsub: true, character: true, draft: true, editByText: true }; localStorage.setItem(k, JSON.stringify(s)); })()"   # 실험실 기능을 켠 채로 시험해요
with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 900}).new_page(); page.add_init_script(LAB_ON)
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(PICS); page.wait_for_function("__potato.state.project.canvases.length === 2 && __potato.gem && __potato.enc")
    assert P(page, MP4) > 500
    P(page, MOCK)
    P(page, "__potato.store.state.project.activeCanvas = __potato.state.project.canvases.find(c => c.name.includes('첫')).id; __potato.emit()")

    # ---- 1) 1.1 설정은 한 번만 1.2로 옮기고 알려요 (구글이 1.1 요청을 1.2로 보내요) ----
    P(page, "__potato.settings.set('vid', { model: 'gemini-omni-1.1-flash', res: '720p', prompt: '' })")
    open_vid(page)
    s = P(page, "__potato.settings.get('vid')"); assert s['model'] == M12 and s['m12'] is True, s
    assert '1.2로 보내고' in toasts(page) and page.input_value('input[aria-label="영상 모델"]') == M12, toasts(page)
    page.keyboard.press('Escape'); hush(page)
    P(page, "__potato.settings.set('vid', { ...__potato.settings.get('vid'), model: 'gemini-omni-1.1-flash' })")   # 일부러 다시 1.1로 바꾸면 그대로 둬요 (한 번만)
    open_vid(page); assert page.input_value('input[aria-label="영상 모델"]') == 'gemini-omni-1.1-flash' and '1.2로 보내고' not in toasts(page)
    page.keyboard.press('Escape'); P(page, "__potato.settings.set('vid', { ...__potato.settings.get('vid'), model: '%s' })" % M12)

    # ---- 2) 길이 맞추기, 금액 어림, 영어 글 만들기 (함수) ----
    assert P(page, "['image', 'pair', 'ref', 'text', 'extend'].map(m => [__potato.gem.omniSec(m, 1), __potato.gem.omniSec(m, 12), __potato.gem.omniSec(m, 40)])") == [[3, 12, 15], [3, 10, 10], [3, 12, 15], [3, 12, 15], [3, 10, 10]]
    est = P(page, "[['360p', 5], ['720p', 10], ['1080p', 8], ['4k', 15]].map(([r, s]) => __potato.gem.estVid('%s', r, s, { imgs: 0 }))" % M12)
    want = [(300 * 1.5 + s * t * 12) / 1e6 for t, s in [(1931, 5), (5792, 10), (8688, 8), (17376, 15)]]
    assert all(abs(a - b) < 1e-9 for a, b in zip(est, want)), (est, want)
    assert abs(want[1] / 10 - 0.07) < 0.001 and abs((17376 * 12 / 1e6) - 0.209) < 0.001   # 1초에 720p 약 $0.07, 4K 약 $0.209
    # 1.1은 12월 3일부터 1.2 요금, 그 전 기록은 예전 요금($17.5)으로 셈해요
    c11 = P(page, "[__potato.gem.costOf({ t: Date.now(), model: 'gemini-omni-1.1-flash', in: 0, out: 1e6 }), __potato.gem.costOf({ t: new Date(2026, 11, 1).getTime(), model: 'gemini-omni-1.1-flash', in: 0, out: 1e6 })]")
    assert c11 == [12, 17.5], c11
    rs = P(page, "__potato.gem.refSentences([{ g: 'A' }, { g: 'A' }, { g: 'B' }, { g: 'M', label: '비 오는 카페' }], { A: '민아' })")
    assert rs[0].startswith('Image 1 and image 2 show the same person: Character A (민아).') and rs[1].startswith('Image 3 shows: Character B.') and rs[2] == 'Image 4 is a reference for the mood, setting, lighting and props (비 오는 카페).', rs
    t = P(page, "__potato.gem.omniPrompt({ mode: 'image', prompt: 'wave', lines: [{ who: '민아', text: '안녕 \"너\"', tone: 'whispering softly' }], sound: 'music', soundText: '잔잔한 피아노' })").split('\n')
    assert t[1] == 'wave' and 'lip sync' in t[2] and t[3] == '- 민아 (whispering softly): "안녕 \'너\'"' and t[4] == 'Audio: background music: 잔잔한 피아노.', t
    assert 'lip sync' not in P(page, "__potato.gem.omniPrompt({ mode: 'image', lines: [{ text: '안녕' }], sound: 'none' })")   # 소리 없음이면 대사는 빼요
    ff = P(page, "[__potato.gem.followFail({ code: 'model', detail: 'Interaction abc not found.' }), __potato.gem.followFail({ code: 'bad', detail: 'Invalid JSON payload received. Unknown name \"previous_interaction_id\": Cannot find field.' }), __potato.gem.followFail({ code: 'model', detail: 'models/x is not found' })]")
    assert ff == ['gone', 'nofollow', ''], ff
    enc = P(page, "(() => { const c = document.createElement('canvas'); c.width = 3000; c.height = 1000; const e = __potato.gem.encPic(c); return [e.w, e.h, e.mime, e.data.length * 0.75 < 20e6]; })()")
    assert enc == [1536, 512, 'image/jpeg', True], enc

    # ---- 3) 그림 한 장을 움직이기: 차례 4칸, 대사·소리, 길이 12초, 360p 초안 ----
    open_vid(page)
    assert page.locator('.aiv-mode').count() == 4 and page.get_attribute('.aiv-mode[data-mode="image"]', 'aria-checked') == 'true'
    assert [x.strip() for x in page.locator('.aiv-step > h3').all_inner_texts()] == ['1. 만드는 방식', '2. 재료', '3. 움직임·소리', '4. 길이·화질']
    page.fill('textarea[aria-label="어떻게 움직일지"]', 'She turns toward the camera.')
    page.click('.aiv-form button:has-text("컷 없이 한 번에 이어 찍기")')
    page.click('.aiv-form button:has-text("+ 대사 더하기")'); page.fill('input[aria-label="대사 1 인물"]', '민아'); page.fill('input[aria-label="대사 1"]', '오랜만이야.'); page.select_option('select[aria-label="대사 1 말투"]', 'warm and affectionate')
    page.select_option('select[aria-label="소리"]', 'sfx'); page.fill('input[aria-label="소리 설명"]', '빗소리')
    assert P(page, SETR + "(['input[aria-label=\"길이 (초)\"]', 12])") == '12'
    page.select_option('select[aria-label="화질"]', '360p')
    e = page.locator('.aiv-form .api-est').inner_text(); assert '12초 기준 (360p)' in e and '1080p로 완성하면 약' in e, e
    page.click('.aiv-send summary'); sendt = page.locator('.aiv-send-text').inner_text()
    assert 'One continuous shot with no cuts.' in sendt and '- 민아 (warm and affectionate): "오랜만이야."' in sendt and 'Audio: natural sound effects that match the action (빗소리). No background music.' in sendt, sendt
    shot(page, 'omni-1-image')
    make(page); wait_videos(page, 1)
    b = last(page)
    assert b['model'] == M12 and [x['type'] for x in b['input']] == ['image', 'text'] and b['input'][0]['mime_type'] == 'image/jpeg', b['input']
    assert b['response_format'] == {'type': 'video', 'aspect_ratio': '16:9', 'resolution': '360p', 'duration': '12s'} and b['generation_config']['video_config']['task'] == 'image_to_video'
    assert b['input'][1]['text'] == sendt and 'previous_interaction_id' not in b
    v1 = P(page, VIDS + "[0]"); V1 = v1['id']
    assert v1['iid'] == 'i1' and v1['sec'] == 12 and v1['res'] == '360p' and v1['kind'] == 'new' and v1['ver'] == 1 and v1['inp'] and v1['req']['mode'] == 'image' and v1['req']['lines'][0]['who'] == '민아' and v1['req']['text'] == sendt, v1
    assert P(page, "__potato.store.idb.get('blobs', 'vin:%s').then(b => b.text()).then(t => JSON.parse(t).length)" % V1) == 1
    s = P(page, "__potato.settings.get('vid')"); assert s['sec'] == 12 and s['res'] == '360p' and s['lines'][0]['text'] == '오랜만이야.' and s['sound'] == 'sfx', s

    # ---- 4) 첫→끝 잇기: 길이는 10초까지, 끝 장면은 다른 그림판에서 골라요 ----
    mode(page, 'pair')
    assert page.get_attribute('input[aria-label="길이 (초)"]', 'max') == '10' and page.input_value('input[aria-label="길이 (초)"]') == '10'
    make(page); page.wait_for_timeout(200); assert '끝 장면 그림을 골라 주세요' in toasts(page); hush(page)
    page.click('.aiv-form button:has-text("끝 장면 고르기…")'); page.wait_for_selector('.dlg[aria-label="끝 장면 그림 고르기"]')
    page.click('.dlg[aria-label="끝 장면 그림 고르기"] button:has-text("끝장면")'); page.wait_for_selector('canvas.aiv-pre.end')
    shot(page, 'omni-2-pair')
    make(page); wait_videos(page, 2)
    b = last(page)
    assert [x['type'] for x in b['input']] == ['image', 'image', 'text'] and b['response_format']['duration'] == '10s' and 'ends exactly on the second image' in b['input'][2]['text']
    assert b['input'][0]['data'] != b['input'][1]['data']
    assert P(page, VIDS + "[0].name") == '첫장면 → 끝장면'

    # ---- 5) 참고 그림: 인물 A·B는 3장까지, 모두 6장까지. 역할 문장을 앱이 적어요 ----
    mode(page, 'ref')
    mk = "(([w, h, col]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, w, h); return c; })"
    add = lambda g, w, h, name, label='': P(page, "__potato.gem.vidUi().addRef('%s', %s([%d, %d, '#c33']), '%s', '%s')" % (g, mk, w, h, name, label))
    assert add('A', 2400, 1200, 'a1') and add('A', 300, 300, 'a2') and add('B', 300, 300, 'b1') and add('M', 300, 300, 'm1')
    page.fill('input[aria-label="인물 A 이름"]', '민아'); page.fill('input[aria-label="분위기·소품 1 설명"]', '비 오는 카페')
    assert add('A', 50, 50, 'a3') and not add('A', 50, 50, 'a4')   # 인물 한 명에 3장까지
    assert add('M', 50, 50, 'm2') and not add('M', 50, 50, 'm3') and P(page, "__potato.gem.vidUi().refs.length") == 6   # 모두 6장까지
    assert page.locator('.aiv-refs button:has-text("+ 그림 넣기")').count() == 0
    page.click('.aiv-slot button[aria-label="인물 A 3 빼기"]'); page.click('.aiv-slot button[aria-label="분위기·소품 2 빼기"]'); assert P(page, "__potato.gem.vidUi().refs.length") == 4
    st = page.locator('.aiv-send-text').inner_text(); assert 'Image 1 and image 2 show the same person: Character A (민아).' in st and '(비 오는 카페)' in st, st
    shot(page, 'omni-3-ref')
    make(page); wait_videos(page, 3)
    b = last(page); tx = b['input'][-1]['text']
    assert [x['type'] for x in b['input']] == ['image'] * 4 + ['text'] and b['generation_config']['video_config']['task'] == 'reference_to_video'
    assert 'Image 3 shows: Character B.' in tx and 'Image 4 is a reference for the mood, setting, lighting and props (비 오는 카페).' in tx and '<IMAGE_REF' not in tx, tx
    big = P(page, "new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.src = 'data:image/jpeg;base64,' + __sent.filter(s => s.b).at(-1).b.input[0].data; })")
    assert big == [1536, 768], big   # 긴 쪽 1536으로 줄여 보내요

    # ---- 6) 글로만 만들기 ----
    mode(page, 'text'); page.fill('textarea[aria-label="어떻게 움직일지"]', ''); page.click('button[aria-label="대사 1 빼기"]')
    make(page); page.wait_for_timeout(200); assert '어떤 장면인지 적어 주세요' in toasts(page); hush(page)
    page.fill('textarea[aria-label="어떻게 움직일지"]', 'A quiet street at night.'); P(page, SETR + "(['input[aria-label=\"길이 (초)\"]', 15])")
    make(page); wait_videos(page, 4)
    b = last(page); assert [x['type'] for x in b['input']] == ['text'] and b['generation_config']['video_config']['task'] == 'text_to_video' and b['response_format']['duration'] == '15s'

    # ---- 7) 결과 다듬기: 말로 고치기 → v2 ----
    page.keyboard.press('Escape'); open_vid(page); openItem(page, V1)
    page.click(item(page, V1) + ' button:has-text("말로 고치기")'); page.fill('textarea[aria-label="고칠 내용"]', 'Make it night.')
    page.click(item(page, V1) + ' button:has-text("고친 판 만들기")'); wait_videos(page, 5)
    b = last(page)
    assert b['previous_interaction_id'] == 'i1' and [x['type'] for x in b['input']] == ['text'] and b['input'][0]['text'].startswith('Edit the previous video.') and b['input'][0]['text'].endswith('Make it night.')
    assert b['response_format'] == {'type': 'video', 'aspect_ratio': '16:9', 'resolution': '360p', 'duration': '12s'} and b['generation_config']['video_config']['task'] == 'edit'
    v2 = P(page, VIDS + "[0]"); assert v2['parent'] == V1 and v2['ver'] == 2 and v2['kind'] == 'edit' and v2['sec'] == 12 and not v2['inp'], v2
    page.wait_for_selector('.aiv-item.sub >> text=v2 · 말로 고침')

    # ---- 8) 뒤로 이어 만들기: 12 + 10 = 22초 → 22 + 8 = 30초 → 더는 못 이어요 ----
    openItem(page, V1); page.click(item(page, V1) + ' button:has-text("뒤로 이어 만들기")')
    assert page.get_attribute('input[aria-label="이어 붙일 길이 (초)"]', 'max') == '10'
    P(page, SETR + "(['input[aria-label=\"이어 붙일 길이 (초)\"]', 10])"); assert '10초 더 → 모두 22초' in page.locator('.aiv-follow').inner_text()
    page.click(item(page, V1) + ' button:text-is("이어 만들기")'); wait_videos(page, 6)
    b = last(page); assert b['previous_interaction_id'] == 'i1' and b['response_format']['duration'] == '10s' and b['input'][0]['text'].startswith('Extend the previous video by 10 seconds.') and b['generation_config']['video_config']['task'] == 'extend'
    v3 = P(page, VIDS + "[0]"); V3 = v3['id']; assert v3['sec'] == 22 and v3['ver'] == 3 and v3['parent'] == V1 and v3['iid'] == 'i6', v3
    openItem(page, V3); page.click(item(page, V3) + ' button:has-text("뒤로 이어 만들기")')
    assert page.get_attribute('input[aria-label="이어 붙일 길이 (초)"]', 'max') == '8'
    P(page, SETR + "(['input[aria-label=\"이어 붙일 길이 (초)\"]', 8])"); page.click(item(page, V3) + ' button:text-is("이어 만들기")'); wait_videos(page, 7)
    b = last(page); assert b['previous_interaction_id'] == 'i6' and b['response_format']['duration'] == '8s'
    v4 = P(page, VIDS + "[0]"); V4 = v4['id']; assert v4['sec'] == 30 and v4['ver'] == 4 and v4['parent'] == V3
    openItem(page, V4); page.click(item(page, V4) + ' button:has-text("뒤로 이어 만들기")')
    ft = page.locator(item(page, V4) + ' .aiv-follow').inner_text(); assert '이미 30초예요' in ft and page.locator(item(page, V4) + ' .aiv-follow button:text-is("이어 만들기")').count() == 0, ft
    # 15초가 넘는 영상은 말로 고칠 수 없어요
    page.click(item(page, V4) + ' button:has-text("말로 고치기")'); assert '15초까지예요' in page.locator(item(page, V4) + ' .aiv-follow').inner_text()
    assert page.locator(item(page, V4) + ' button:has-text("고화질로 완성하기")').is_disabled()

    # ---- 9) 고화질로 완성하기: 초안(360p)을 4K로 ----
    openItem(page, V1); page.click(item(page, V1) + ' button:has-text("고화질로 완성하기")')
    assert '움직임이 처음과 달라져요' in page.locator('.aiv-follow').inner_text()
    page.select_option('select[aria-label="완성 화질"]', '4k'); assert '4K 기준' in page.locator('.aiv-follow .api-est').inner_text()
    page.click(item(page, V1) + ' button:has-text("고화질로 만들기")'); wait_videos(page, 8)
    b = last(page); assert b['previous_interaction_id'] == 'i1' and b['response_format'] == {'type': 'video', 'aspect_ratio': '16:9', 'resolution': '4k', 'duration': '12s'} and b['input'][0]['text'].startswith('Re-render the previous video exactly')
    v5 = P(page, VIDS + "[0]"); V5 = v5['id']; assert v5['res'] == '4k' and v5['kind'] == 'up' and v5['ver'] == 5 and v5['parent'] == V1
    openItem(page, V5); assert page.locator(item(page, V5) + ' button:has-text("고화질로 완성하기")').count() == 0   # 이미 완성 화질
    tree = page.locator('.aiv-item.sub .aiv-name').all_inner_texts()
    assert tree == ['v2 · 말로 고침', 'v3 · 뒤로 이어 만듦', 'v4 · 뒤로 이어 만듦', 'v5 · 고화질로 완성'], tree
    shot(page, 'omni-4-tree')

    # ---- 10) 판 저장: 저장한 작업에도 parent·ver·대화 번호·설정이 남고, 다시 열어도 그대로 ----
    P(page, "__potato.store.saveNow()")
    saved = P(page, "__potato.store.idb.get('projects', __potato.state.project.id).then(p => p.videos.map(v => [v.id, v.parent, v.ver, v.iid, v.sec, !!v.req]))")
    by = {r[0]: r for r in saved}; assert by[V1][1:] == [None, 1, 'i1', 12, True] and by[V3][1:4] == [V1, 3, 'i6'] and by[V4][1] == V3, saved
    keys = P(page, "__potato.store.blobKeys(__potato.state.project)"); assert 'vin:' + V1 in keys and 'vid:' + V5 in keys
    page.keyboard.press('Escape'); open_vid(page); assert page.locator('.aiv-item.sub').count() == 4

    # ---- 11) 기록이 사라졌으면: 쉬운 안내 + '같은 설정으로 새로 만들기' (처음 보낸 그림과 글로) ----
    P(page, "window.__gone = 'i1'"); hush(page)
    openItem(page, V1); page.click(item(page, V1) + ' button:has-text("고화질로 완성하기")'); page.click(item(page, V1) + ' button:has-text("고화질로 만들기")')
    page.wait_for_selector('.aiv-item.fail'); ftx = page.locator('.aiv-item.fail').inner_text()
    assert '구글 서버에서 사라져서' in ftx and '같은 설정으로 새로 만들기' in ftx, ftx
    n0 = P(page, "__sent.length"); page.click('.aiv-item.fail button:has-text("같은 설정으로 새로 만들기")'); wait_videos(page, 9)
    b = last(page); assert 'previous_interaction_id' not in b and [x['type'] for x in b['input']] == ['image', 'text'] and b['input'][1]['text'] == sendt and b['response_format'] == {'type': 'video', 'aspect_ratio': '16:9', 'resolution': '1080p', 'duration': '12s'}
    assert b['input'][0]['data'] == P(page, "__sent.find(s => s.b && s.b.input[0].type === 'image').b.input[0].data")   # 처음 보낸 그림 그대로
    v6 = P(page, VIDS + "[0]"); assert v6['kind'] == 'redo' and v6['parent'] == V1 and v6['res'] == '1080p' and v6['ver'] == 6
    assert '씨앗(seed)' in toasts(page), toasts(page)
    # 오류 기록에도 구글이 준 말이 남아요
    page.keyboard.press('Escape')

    # ---- 12) 영상 작업실: 앞뒤 장면 잇기 (사이에 넣기 / 앞 장면 바꾸기) ----
    page.keyboard.press('Alt+3'); page.wait_for_selector('.vid-room')
    SQ = "__potato.state.project.sequences[0]"
    P(page, "__potato.video.addScenes(__potato.state.project.media.filter(m => !m.hidden).slice(0, 2).map(m => m.id), 2)"); page.wait_for_function(SQ + " && %s.scenes.length === 2" % SQ)
    page.locator('.vid-scene').nth(0).click()
    page.locator('.vid-scene').nth(0).click(button='right'); assert '앞뒤 장면 잇기' in page.locator('.menu').inner_text(); page.keyboard.press('Escape')
    A, B = P(page, SQ + ".scenes.map(x => x.id)")
    assert P(page, "__potato.run('video.aiBridge')") is not False
    page.wait_for_selector('.dlg[aria-label="AI 영상"] .aiv-mode.on[data-mode="pair"]'); page.wait_for_selector('canvas.aiv-pre.end')
    assert '넘어가는 영상' in page.locator('.aiv-form').inner_text() and page.input_value('select[aria-label="다 되면"]') == 'between'
    make(page); page.wait_for_function(SQ + ".scenes.length === 3 && !!%s.scenes[1].clip" % SQ, timeout=30000)
    assert P(page, SQ + ".scenes.map(x => x.id)")[0::2] == [A, B] and P(page, "__potato.store.history.items.at(-1).label") == '앞뒤 장면 잇기'
    b = last(page); assert [x['type'] for x in b['input']] == ['image', 'image', 'text']
    page.keyboard.press('Escape'); page.locator('.vid-scene').nth(0).click()
    assert not P(page, "__potato.cmds().find(c => c.id === 'video.aiBridge').enabled()")   # 바로 뒤가 영상 장면이면 못 이어요
    P(page, "document.activeElement && document.activeElement.blur()"); page.keyboard.press('Control+z'); page.wait_for_function(SQ + ".scenes.length === 2")
    page.locator('.vid-scene').nth(0).click(); page.locator('.vid-scene').nth(1).click(modifiers=['Shift'])   # 붙어 있는 두 장면을 골라도 돼요
    P(page, "__potato.run('video.aiBridge')"); page.wait_for_selector('select[aria-label="다 되면"]'); page.select_option('select[aria-label="다 되면"]', 'replace')
    make(page); page.wait_for_function(SQ + ".scenes.length === 2 && !!%s.scenes[0].clip" % SQ, timeout=30000)
    assert P(page, SQ + ".scenes[1].id") == B
    page.keyboard.press('Escape')
    assert not errs, errs
    br.close()
print('통과')
