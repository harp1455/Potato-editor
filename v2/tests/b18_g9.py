"""베타 17 검수 (전체 화면·접근성·명령 찾기·사용법·문구 묶음): 19·20·56·65·67·71·74·75·76·96·99·104·105
19. 명령 찾기에서 Enter로 고르면 새로 뜬 창의 단추가 또 눌리지 않아요 (내려받기·닫기가 저절로 되지 않아요)
20. 단추 달린 알림이 떠 있을 때 창을 열어도 알림이 창의 확인·취소를 가리지 않아요 (1366x768·1280x720)
56. 명령 찾기에 '용량'·'mb'·'카톡'·'작게'·'webp'로 찾아도 그림 저장 설정·내보내기가 나와요
65. 사용법 맨 앞 '이번 판에 새로 생긴 것', 자세히(아래 설명으로)·열기, 새 판을 처음 켤 때 한 번 알려요
67. 큰 그림판(800x18000)에서 넓히기·좁히기·테두리 고른 곳이 예전과 같은 결과를 빠르게 내요
71. 단추 달린 알림은 창이 떠 있거나 단추에 가 있는 동안 사라지지 않고, 명령 찾기로 단추에 갈 수 있어요
74. 설정 창을 아래로 내려도 왼쪽 탭이 그 자리에 있어요
75. 설정 > 화면 > 글씨 크기 (보통·크게·아주 크게), 다시 켜도 남아요
76. 작업실을 바꿔도 가운데 작업실 단추 묶음이 화면 가운데에 그대로 있어요
96. 숫자·영어로 끝나는 이름 뒤 토씨 ('고른 곳 2'를, 'a.onnx'를, 그림 3장을)
99. 화면 글에 '미리보기' 대신 '미리 보기'
104·105. 사용법의 긴 설명을 나눠 보이고, 설정의 어려운 말에 풀이를 붙여요
    python3 -I tests/b18_g9.py"""
import json, subprocess, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
PAGE = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []


def ok(c, what, *more):   # 하나가 틀려도 끝까지 보고 마지막에 한꺼번에 알려요
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:500] for m in more]), flush=True)
    if not c: FAIL.append(what)


def start(br, w=1366, hh=768, downloads=None):
    ctx = br.new_context(viewport={'width': w, 'height': hh}, accept_downloads=True); page = ctx.new_page(); page.set_default_timeout(20000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    if downloads is not None: page.on('download', lambda d: downloads.append(d.suggested_filename))
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.keys")
    return ctx, page


PIC = """async ([w, h, name]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#888'; g.fillRect(0, 0, w, h);
  const b = await new Promise(r => c.toBlob(r)); await __potato.image.importFiles([new File([b], name, { type: 'image/png' })], { asNew: true }); }"""
TOASTS = "[...document.querySelectorAll('.toast')].map(t => t.innerText)"
# 알림이 창과 겹치는지, 창의 단추·제목 가운데를 누르면 알림이 대신 눌리는지
OV = """() => { const ts = [...document.querySelectorAll('.toast')].map(t => t.getBoundingClientRect()); const d = [...document.querySelectorAll('.dlg')].at(-1).getBoundingClientRect();
  const hit = [...document.querySelectorAll('.dlg .btn, .dlg .icon-btn, .dlg h2')].filter(b => { const r = b.getBoundingClientRect(); if (!r.width || r.bottom < 0 || r.top > innerHeight) return false; const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e && e.closest('.toast'); }).map(b => b.textContent);
  return { n: ts.length, over: ts.some(t => t.left < d.right && t.right > d.left && t.top < d.bottom && t.bottom > d.top), hit }; }"""


def pal(page, q):   # 명령 찾기에 q를 넣고 보이는 명령 이름들
    page.keyboard.press('Control+k'); page.wait_for_selector('.pal-input'); page.keyboard.type(q); page.wait_for_timeout(200)
    return P(page, "[...document.querySelectorAll('.pal-item .pal-title')].map(b => b.textContent)")


def josa96():
    js = """import { jo, withJo } from %s;
const cases = [['고른 곳 2','을/를','를'],['고른 곳 1','을/를','을'],['고른 곳 10','을/를','을'],['고른 곳 4','이/가','가'],['고른 곳 9','은/는','는'],['그림 3장, 영상 2개','을/를','를'],['그림 3장','을/를','을'],
  ["'a.onnx'",'을/를','를'],['k.png','을/를','를'],['backup.zip','을/를','을'],['model','을/를','을'],['폴더','으로/로','로'],['파일','으로/로','로'],['그림','으로/로','으로'],['MP3','을/를','을'],
  ['7','으로/로','로'],['3','으로/로','으로'],['고양이','이/가','가'],['산','과/와','과'],['WebGPU','을/를','를'],['HTML','을/를','을'],['1000','을/를','을']];
console.log(JSON.stringify({ bad: cases.filter(([w, p, want]) => jo(w, p) !== want).map(([w, p]) => [w, p, jo(w, p)]), w: withJo('고른 곳 2', '을/를') }));""" % json.dumps((HERE.parent / 'src/core/josa.js').as_uri())
    r = subprocess.run(['node', '--input-type=module', '-e', js], capture_output=True, text=True, timeout=60)
    out = json.loads(r.stdout.strip() or '{}') if r.returncode == 0 else {'err': r.stderr}
    ok(out.get('bad') == [] and out.get('w') == '고른 곳 2를', '토씨 도구가 숫자·영어·한글 끝소리에 맞게 골라요', out)


def palette19_56_71(br):
    downs = []; ctx, page = start(br, downloads=downs)
    P(page, PIC, [400, 300, 'k.png']); page.wait_for_function("__potato.state.project.canvases.length === 1"); page.wait_for_timeout(300)
    P(page, "() => { window.__ev = []; addEventListener('click', e => __ev.push(String(e.target.className || e.target.tagName)), true); }")
    # --- 19: Enter로 연 창에서 단추가 또 눌리지 않아요 ---
    for q, want in [('설정…', '설정'), ('오류 기록…', '오류 기록')]:
        P(page, "window.__ev = []"); d0 = len(downs)
        names = pal(page, q); i = names.index(q) if q in names else 0
        for _ in range(i): page.keyboard.press('ArrowDown')
        page.keyboard.press('Enter'); page.wait_for_timeout(700)
        dl = P(page, "[...document.querySelectorAll('.dlg')].map(d => d.getAttribute('aria-label'))")
        ok(any(want in (x or '') for x in dl) and P(page, "__ev") == [] and downs[d0:] == [], f"명령 찾기 Enter로 '{q}' 창이 열리고 그 안의 단추는 눌리지 않아요", dl, P(page, "__ev"), downs[d0:])
        for _ in range(3): page.keyboard.press('Escape'); page.wait_for_timeout(100)
    # --- 56: 용량·크기 낱말로 찾기 ---
    for q in ['용량', 'mb', '카톡', '작게', 'webp']:
        names = pal(page, q); page.keyboard.press('Escape'); page.wait_for_timeout(80)
        ok(any(n.startswith('그림 저장 설정') for n in names) and any(n.startswith('그림판 내보내기') for n in names), f"명령 찾기 '{q}' → 그림 저장 설정·그림판 내보내기", names[:8])
    # --- 71: 단추 달린 알림은 창이 떠 있는 동안·단추에 가 있는 동안 남아요 ---
    P(page, "document.querySelectorAll('.toast').forEach(t => t.remove()); window.__hit = 0")
    P(page, "__potato.toast('시험 알림이에요.', '', { label: '해 보기', run: () => { window.__hit++; } })"); page.wait_for_timeout(200)
    P(page, "__potato.run('app.settings')"); page.wait_for_selector('.set-nav'); page.wait_for_timeout(7500)
    ok('시험 알림이에요.해 보기' in [t.replace('\n', '') for t in P(page, TOASTS)], '창이 떠 있는 동안은 단추 달린 알림이 사라지지 않아요 (7.5초)', P(page, TOASTS))
    page.keyboard.press('Escape'); page.wait_for_timeout(200)
    names = pal(page, '알림 단추')
    ok('방금 뜬 알림의 단추로 가기' in names, "명령 찾기에 '방금 뜬 알림의 단추로 가기'가 있어요", names)
    i = names.index('방금 뜬 알림의 단추로 가기') if '방금 뜬 알림의 단추로 가기' in names else 0
    for _ in range(i): page.keyboard.press('ArrowDown')
    page.keyboard.press('Enter'); page.wait_for_timeout(200)
    ok(P(page, "document.activeElement.classList.contains('toast-act') && document.activeElement.textContent") == '해 보기', 'Enter로 알림 단추에 가요')
    page.wait_for_timeout(5000); ok(len(P(page, TOASTS)) == 1, '단추에 가 있는 동안은 사라지지 않아요 (5초)', P(page, TOASTS))
    page.keyboard.press('Enter'); page.wait_for_timeout(200)
    ok(P(page, "window.__hit") == 1 and P(page, TOASTS) == [], 'Enter로 알림 단추가 눌리고 알림은 닫혀요', P(page, "window.__hit"), P(page, TOASTS))
    P(page, "__potato.toast('두 번째 알림이에요.', '', { label: '해 보기', run: () => {} })"); page.wait_for_timeout(200)
    P(page, "__potato.run('app.settings')"); page.wait_for_selector('.set-nav'); page.wait_for_timeout(800); page.keyboard.press('Escape')
    page.wait_for_function("document.querySelectorAll('.toast').length === 0", timeout=12000)
    ok(True, '창을 닫은 뒤에는 알림이 잠시 뒤 스스로 사라져요')
    ok(not page.errs, '오류 없음 (명령 찾기·알림)', page.errs); ctx.close()


def toast20(br):
    for w, hh in [(1366, 768), (1280, 720)]:
        ctx, page = start(br, w, hh)
        P(page, PIC, [400, 300, 'k.png']); page.wait_for_function("__potato.state.project.canvases.length === 1"); page.wait_for_timeout(300)
        P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
        P(page, PIC, [400, 300, 'k.png']); page.wait_for_timeout(500)   # 같은 그림 알림 ('그래도 새로 넣기')
        ok(any('그래도' in t for t in P(page, TOASTS)), f'{w}: 같은 그림 알림이 떠요', P(page, TOASTS))
        P(page, "__potato.settings.set('imgSave', { ...(__potato.settings.get('imgSave') || {}), cap: { on: true, mb: 5, png: 'shrink' } })")
        for c in ['file.saveCfg', 'file.exportDlg', 'app.settings', 'help.guide']:
            P(page, "c => __potato.run(c)", c); page.wait_for_timeout(500)
            r = P(page, OV)
            ok(r['n'] >= 1 and not r['over'] and not r['hit'], f'{w}x{hh} {c}: 알림이 창과 겹치지 않고 단추를 가리지 않아요', r)
            page.keyboard.press('Escape'); page.wait_for_timeout(250)
        ok(not page.errs, f'{w}: 오류 없음', page.errs); ctx.close()


def screen74_75_76_105(br):
    ctx, page = start(br)
    # --- 76: 작업실 단추 묶음이 가운데에 ---
    for w, hh in [(1366, 768), (1280, 720)]:
        page.set_viewport_size({'width': w, 'height': hh}); xs = []
        for room in ['image', 'cut', 'video', 'batch']:
            P(page, "r => __potato.settings.set('room', r)", room); page.wait_for_timeout(250)
            xs.append(P(page, "(() => { const s = document.querySelector('.room-switch').getBoundingClientRect(); const ov = [...document.querySelectorAll('.top-side > *')].some(e => { const q = e.getBoundingClientRect(); return q.width > 0 && q.right > s.left + 0.5 && q.left < s.right - 0.5; }); return [Math.round(s.left + s.width / 2), ov]; })()"))
        ok(all(abs(x - w / 2) <= 1 and not ov for x, ov in xs), f'{w}: 네 작업실 모두 작업실 단추 묶음이 화면 가운데에 있고 겹치지 않아요', xs)
    page.set_viewport_size({'width': 1366, 'height': 768}); P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(200)
    # --- 74: 설정 탭이 따라와요 ---
    P(page, "__potato.run('app.settings')"); page.wait_for_selector('.set-nav'); page.click('.set-tab >> text=AI 팩'); page.wait_for_timeout(800)
    t0 = P(page, "Math.round(document.querySelector('.set-tab').getBoundingClientRect().top)")
    page.mouse.move(800, 400); page.mouse.wheel(0, 1200); page.wait_for_timeout(300)
    r = P(page, "(() => { const b = document.querySelector('.dlg-body'); return [b.scrollTop, Math.round(document.querySelector('.set-tab').getBoundingClientRect().top)]; })()")
    ok(r[0] > 100 and r[1] == t0, '설정 창을 내려도 왼쪽 탭이 그 자리에 있어요', t0, r)
    # --- 105: 어려운 말에 풀이 ---
    txt = page.locator('.dlg-body').inner_text()
    ok('그래픽카드' in txt and 'CPU(컴퓨터의 기본 계산 장치)' in txt and '배경을 지워요' in txt, 'AI 팩 설명이 쉬운 말이에요', txt[:300])
    page.click('.set-tab >> text=AI와 API'); page.wait_for_timeout(300)
    ok('토큰은 AI가 글의 양을 세는 단위예요' in page.locator('.dlg-body').inner_text(), "사용 기록의 '토큰'에 풀이가 붙어요")
    # --- 75: 글씨 크기 ---
    page.click('.set-tab >> text=화면'); page.wait_for_timeout(200)
    fs = lambda: P(page, "parseFloat(getComputedStyle(document.querySelector('.mb-item')).fontSize)")
    f0 = fs(); page.click('.dlg >> text=아주 크게'); page.wait_for_timeout(200); f1 = fs()
    ok(abs(f1 - f0 * 1.3) < 0.2 and P(page, "__potato.settings.get('fontScale')") == 1.3, "글씨 크기 '아주 크게'로 메뉴 글씨가 1.3배가 돼요", f0, f1)
    page.keyboard.press('Escape'); page.reload(); page.wait_for_function("window.__potato && __potato.store"); page.wait_for_timeout(300)
    ok(abs(fs() - f1) < 0.1 and P(page, "() => document.querySelector('.top').scrollWidth <= innerWidth"), '다시 켜도 큰 글씨가 남고 위쪽 줄이 넘치지 않아요', fs())
    P(page, "__potato.run('app.settings')"); page.wait_for_selector('.set-nav'); page.click('.dlg >> text=보통'); page.wait_for_timeout(200)
    ok(abs(fs() - f0) < 0.1, "'보통'으로 되돌리면 처음 크기예요", fs())
    page.keyboard.press('Escape')
    ok(not page.errs, '오류 없음 (화면)', page.errs); ctx.close()


def help65_99_104(br):
    ctx, page = start(br)
    page.keyboard.press('F1'); page.wait_for_selector('.help'); page.wait_for_timeout(200)
    secs = P(page, "[...document.querySelectorAll('.help-sec')].map(s => s.dataset.sec)")
    ok(secs and secs[0] == '이번 판에 새로 생긴 것', "사용법 맨 앞이 '이번 판에 새로 생긴 것'이에요", secs[:3])
    txt = page.locator('.help').inner_text()
    ok('미리보기' not in txt and '미리 보기' in txt, "사용법에 '미리보기'가 없고 '미리 보기'로 써요")
    n = P(page, "document.querySelectorAll('.help-more').length")
    ok(n >= 20, '긴 설명은 앞의 요점과 뒤의 알아 둘 것으로 나눠 보여요', n)
    longest = P(page, "Math.max(...[...document.querySelectorAll('.help td')].map(td => [...td.childNodes].filter(x => x.nodeType === 3).map(x => x.textContent.length).reduce((a, b) => Math.max(a, b), 0)))")
    ok(longest < 400 and P(page, "document.querySelectorAll('.help-step').length") >= 4, '한 덩이 글이 너무 길지 않고, ①②③ 차례는 줄을 바꿔 보여요', longest)
    row = '.help-sec[data-sec="이번 판에 새로 생긴 것"] tr[data-row="대사 한꺼번에 넣기"]'
    page.click(row + ' >> text=자세히'); page.wait_for_timeout(300)
    r = P(page, "(() => { const tr = document.querySelector('.help-sec[data-sec=\"컷 작업실\"] tr[data-row=\"대사 한꺼번에 넣기\"]'), b = document.querySelector('.help'); const y = tr.getBoundingClientRect().top - b.getBoundingClientRect().top; return [Math.round(y), tr.classList.contains('help-hit')]; })()")
    ok(0 <= r[0] < 200 and r[1], "'자세히'를 누르면 아래 컷 작업실 설명으로 가서 밝게 보여요", r)
    page.click(row + ' >> text=열기'); page.wait_for_timeout(700)
    r = P(page, "[__potato.settings.get('room'), document.querySelectorAll('.help').length, " + TOASTS + "]")
    ok(r[0] == 'cut' and r[1] == 0 and any('지금 열 수 없어요' in t for t in r[2]), "'열기'는 그 작업실로 가고, 지금 쓸 수 없으면 까닭을 알려요", r)
    page.keyboard.press('Escape'); P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(200)
    P(page, PIC, [300, 200, 'k.png']); page.wait_for_function("__potato.state.project.canvases.length === 1")
    page.keyboard.press('F1'); page.wait_for_selector('.help'); page.wait_for_timeout(200)
    page.click('.help-sec[data-sec="이번 판에 새로 생긴 것"] tr[data-row="용량 맞추기"] >> text=열기'); page.wait_for_timeout(700)
    dl = P(page, "[...document.querySelectorAll('.dlg')].map(d => d.getAttribute('aria-label'))")
    ok(len(dl) == 1 and '저장' in dl[0], "'용량 맞추기'의 '열기'로 그림 저장 설정이 열려요", dl)
    page.keyboard.press('Escape'); page.wait_for_timeout(200)
    # 새 판을 처음 켜면 한 번 알려요 ('보기'를 누르면 사용법)
    P(page, "__potato.settings.set('seenVer', '옛 판')"); page.reload(); page.wait_for_function("window.__potato && __potato.store"); page.wait_for_timeout(2200)
    ts = P(page, TOASTS); ok(any('새 판' in t and '이번 판에 새로 생긴 것' in t for t in ts), '새 판을 처음 켜면 새로 생긴 것을 알려요', ts)
    page.click('.toast-act >> text=보기'); page.wait_for_selector('.help'); ok(True, "알림의 '보기'로 사용법이 열려요")
    page.keyboard.press('Escape'); page.reload(); page.wait_for_function("window.__potato && __potato.store"); page.wait_for_timeout(2200)
    ok(not any('새 판' in t for t in P(page, TOASTS)), '두 번째로 켤 때는 알리지 않아요')
    # 99: 영상 작업실 글
    P(page, "__potato.settings.set('room', 'video')"); page.wait_for_timeout(400)
    ok('미리보기' not in P(page, "document.body.innerText + [...document.querySelectorAll('[aria-label],[title]')].map(e => (e.getAttribute('aria-label') || '') + (e.title || '')).join(' ')"), "영상 작업실 화면에 '미리보기'가 없어요")
    ok(not page.errs, '오류 없음 (사용법)', page.errs); ctx.close()


def sel96_67(br):
    ctx, page = start(br, 1440, 900)
    page.wait_for_function("__potato.image.selmore && __potato.sel")
    P(page, PIC, [400, 300, 'k.png']); page.wait_for_function("__potato.state.project.canvases.length === 1")
    P(page, "() => __potato.sel.selFor(__potato.store.canvasOf())")
    P(page, "__potato.sel.selRect('new', 50, 50, 100, 100)")
    P(page, "async () => { await __potato.image.selmore.saveSel('고른 곳 1'); await __potato.image.selmore.saveSel('고른 곳 2'); }")
    P(page, "__potato.run('sel.load')"); page.wait_for_selector('.dlg >> text=저장한 고른 곳 불러오기')
    page.click('.dlg-foot >> text=지우기'); page.wait_for_timeout(200)
    t = page.locator('.dlg').last.inner_text()
    ok("'고른 곳 2'를 지울까요?" in t, "지우기 확인에 '고른 곳 2'를 이라고 써요", t)
    for _ in range(3): page.keyboard.press('Escape'); page.wait_for_timeout(100)
    # --- 67: 큰 그림판의 넓히기·좁히기·테두리 (결과는 예전과 같고, 시간은 넉넉히 잡아요) ---
    P(page, PIC, [800, 18000, '긴 그림.png']); page.wait_for_function("__potato.state.project.canvases.length === 2"); page.wait_for_timeout(300)
    P(page, "() => __potato.sel.selFor(__potato.store.canvasOf())")
    B = "__potato.sel.selBounds()"
    A = "((x, y) => __potato.sel.sel.cv.getContext('2d').getImageData(x, y, 1, 1).data[3])"
    def timed(js):
        t0 = time.time(); P(page, js); return round((time.time() - t0) * 1000)
    P(page, "__potato.sel.selRect('new', 100, 4000, 400, 6000)")
    ms = timed("__potato.sel.selGrow(100)")
    ok(P(page, B) == {'x': 0, 'y': 3900, 'w': 600, 'h': 6200} and P(page, A + "(100, 3901)") == 255 and P(page, A + "(1, 3901)") == 0, '800x18000에서 100px 넓히기 결과가 맞아요 (모서리는 둥글게)', P(page, B))
    ok(ms < 6000, f'100px 넓히기가 오래 멈추지 않아요 ({ms}ms)', ms)
    ms = timed("__potato.sel.selGrow(-150)")
    ok(P(page, B) == {'x': 150, 'y': 4050, 'w': 300, 'h': 5900}, '이어서 150px 좁히기 결과가 맞아요', P(page, B))
    ok(ms < 6000, f'150px 좁히기가 오래 멈추지 않아요 ({ms}ms)', ms)
    ok(not page.errs, '오류 없음 (고른 곳)', page.errs); ctx.close()


with sync_playwright() as pw:
    print('josa96', flush=True)
    try: josa96()
    except Exception as ex: ok(False, 'josa96 멈춤', repr(ex))
    br = pw.chromium.launch(channel='chrome')
    for f in (palette19_56_71, toast20, screen74_75_76_105, help65_99_104, sel96_67):
        print(f.__name__, flush=True)
        try: f(br)
        except Exception as ex: ok(False, f.__name__ + ' 멈춤', repr(ex))
    br.close()
if FAIL:
    print('틀림:', FAIL); sys.exit(1)
print('모두 통과')
