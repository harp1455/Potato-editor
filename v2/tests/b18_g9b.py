"""베타 17 검수 2차 (전체 화면·접근성·명령 찾기·사용법·문구 묶음): 20·65·67·75·76·96·104·105
20. 작은 창(1024x640·900x700·800x600)에서 알림이 여럿(오류 알림·단추 알림 포함) 떠 있어도 창의 탭·칸·단추·제목을 가로채지 않아요.
    창 제목 줄에 가장 새 알림 하나만 한 줄로 보이고, 알림 단추는 그대로 눌려요
65. '이번 판에 새로 생긴 것'의 '자세히'가 모두 아래 설명 줄을 찾아요 (다른 묶음이 줄 이름을 바꾸면 여기서 잡아요).
    지금 열 수 없는 기능의 '열기'는 그 기능이 아는 까닭(예: R2 그림이 없어요)을 알려요
67. 긴 웹툰(800x18000)에서 넓히기·번지게·테두리 선(100 가운데·20 바깥)을 해도 화면이 0.3초 넘게 멈추지 않고, 결과는 예전 셈과 같아요.
    되돌리기도 되고, 셈하는 동안 고른 곳이 바뀌면 결과를 버려요
75. 글씨 '아주 크게'면 바탕 글씨를 물려받는 글(설정 탭·고르기 제목·레이어 이름 등)도 1.3배. 도구 단추에 이름 보이기
76. 창 폭 900~1366, 글씨 1·1.3배에서 위쪽 메뉴 이름이 꺾이지 않고 넘치지 않아요. 1152 이상(보통 글씨)은 작업실 묶음이 가운데
96. 토씨: 괄호 풀이 앞 낱말로, 보관함 한 장 넣기 알림, 소스에 이름 뒤 고정 토씨('${…name}'을) 꼴이 남지 않았는지
104. 사용법의 글 덩이(앞 글·알아 둘 것·차례)가 모두 280자 아래
105. 그림 저장 설정·내보내기 창의 긴 설명은 '자세히'로 접고, PSD·MB에 풀이
    python3 -I tests/b18_g9b.py"""
import json, re, subprocess, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
PAGE = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []


def ok(c, what, *more):   # 하나가 틀려도 끝까지 보고 마지막에 한꺼번에 알려요
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:600] for m in more]), flush=True)
    if not c: FAIL.append(what)


def start(br, w=1366, hh=768):
    ctx = br.new_context(viewport={'width': w, 'height': hh}); page = ctx.new_page(); page.set_default_timeout(30000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.keys")
    return ctx, page


PIC = """async ([w, h, name]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#888'; g.fillRect(0, 0, w, h); g.fillStyle = '#c33'; g.fillRect(10, 10, w / 3, h / 3);
  const b = await new Promise(r => c.toBlob(r)); await __potato.image.importFiles([new File([b], name, { type: 'image/png' })], { asNew: true }); }"""
TOASTS = "[...document.querySelectorAll('.toast')].map(t => t.innerText)"


# ---------------- 96 (소스·토씨 도구) ----------------
def josa96_src():
    js = """import { jo } from %s;
const cases = [['관절 점 찾기 (133점)','을/를','를'],['사람 찾기 (캐릭터 움직이기)','을/를','를'],['내 리깅 모델(얼굴)','을/를','을'],['눈 찾기, 손 찾기','을/를','를'],['(2)','을/를','를'],['고른 곳 2','을/를','를'],["'a.onnx'",'을/를','를'],['더빙','을/를','을'],['글자','을/를','를'],['2048','이/가','이'],['1536','으로/로','으로'],['몸통','으로/로','으로'],['팔','으로/로','로'],['c-seg-precise.onnx','은/는','는'],["'a.mp3' 외 3개",'은/는','는'],["'a.mp3'",'은/는','은']];
console.log(JSON.stringify(cases.filter(([w, p, want]) => jo(w, p) !== want).map(([w, p]) => [w, p, jo(w, p)])));""" % json.dumps((HERE.parent / 'src/core/josa.js').as_uri())
    r = subprocess.run(['node', '--input-type=module', '-e', js], capture_output=True, text=True, timeout=60)
    ok(r.returncode == 0 and r.stdout.strip() == '[]', '토씨 도구: 괄호 풀이는 그 앞 낱말로, 숫자·영어 끝소리', r.stdout, r.stderr)
    # 이름을 넣은 자리 바로 뒤에 고정 토씨를 붙인 꼴: '${…}'을 / ${….name}을. 끝소리가 정해진 것(확장자가 늘 같은 파일 이름 등)만 허락해요
    ALLOW = {('ui/czreview.js', 'finLabel()'), ('ui/bin.js', 'zipName'), ('rooms/image.js', 'zipName'), ('rooms/character.js', 'F.fmt'), ('rooms/imgpsd.js', 'files[0].name'),
             ('rooms/video.js', 'name'), ('rooms/video.js', 'file'), ('rooms/vspeed.js', 'n'), ('rooms/image.js', 'name'), ('rooms/cut.js', 'files[0].name'), ('ui/czlearn.js', 'who')}   # czlearn의 who는 늘 '…모델'
    pat = re.compile(r"\$\{([^{}]*)\}('?)(을|를|은|는|이|가|으로|과|와)(?=[\s.,?!:)'])")
    bad = []
    for f in sorted((HERE.parent / 'src').rglob('*.js')):
        rel = f.relative_to(HERE.parent / 'src').as_posix()
        if rel.startswith('legacy/'): continue
        for i, line in enumerate(f.read_text(encoding='utf-8').splitlines(), 1):
            code = line.split('//')[0] if line.lstrip().startswith('//') else line
            for m in pat.finditer(code):
                expr, quoted = m.group(1).strip(), m.group(2)
                named = quoted or re.search(r'(^|\.)(name|names|n|label|who|file)$', expr)
                if named and (rel, expr) not in ALLOW: bad.append(f'{rel}:{i}: ${{{expr}}}{quoted}{m.group(3)}')
    ok(not bad, "이름 뒤에 고정 토씨를 붙인 곳이 없어요 ('${…name}'을 꼴)", bad[:20])


# ---------------- 20 ----------------
HIT = """() => { const ts = [...document.querySelectorAll('.toast')].filter(t => t.getBoundingClientRect().width > 0).map(t => t.getBoundingClientRect()); const dd = [...document.querySelectorAll('.dlg')].at(-1);
  const hit = [...dd.querySelectorAll('button, input, select, textarea, h2, .set-tab, a, label')].filter(b => { const r = b.getBoundingClientRect(); if (!r.width || !r.height) return false; const cx = r.left + r.width / 2, cy = r.top + r.height / 2; if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) return false; const e = document.elementFromPoint(cx, cy); return e && e.closest('.toast'); }).map(b => b.tagName + ':' + (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 14));
  const h2 = dd.querySelector('.dlg-head h2'), g = document.createRange(); let title = false; if (h2 && h2.textContent) { g.selectNodeContents(h2); const r = g.getBoundingClientRect(); title = ts.some(t => t.left < r.right && t.right > r.left && t.top < r.bottom && t.bottom > r.top); }
  const act = [...document.querySelectorAll('.toast .toast-act')].filter(b => b.getBoundingClientRect().width > 0).map(b => { const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && b.contains(e); });
  const x = dd.querySelector('.dlg-head .icon-btn'), xr = x && x.getBoundingClientRect(), xe = xr && document.elementFromPoint(xr.left + xr.width / 2, xr.top + xr.height / 2);
  return { n: ts.length, hit, title, act, close: !x || x.contains(xe), inview: ts.every(t => t.top >= 0 && t.bottom <= innerHeight && t.left >= 0 && t.right <= innerWidth) }; }"""


def toast20(br):
    for w, hh in [(1024, 640), (900, 700), (800, 600)]:
        ctx, page = start(br, w, hh)
        P(page, PIC, [400, 300, 'k.png']); page.wait_for_function("__potato.state.project.canvases.length === 1"); page.wait_for_timeout(300)
        P(page, "__potato.sel.selFor(__potato.store.canvasOf()); __potato.sel.selRect('new', 10, 10, 100, 100)")
        P(page, "async () => { await __potato.image.selmore.saveSel('가'); }"); page.wait_for_timeout(150)
        P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
        P(page, PIC, [400, 300, 'k.png']); page.wait_for_timeout(500)   # 진짜 같은 그림 알림 ('그래도 새로 넣기')
        P(page, "() => { __potato.toast('두 번째 시험 알림이에요. 조금 긴 글을 넣어서 줄이 바뀌는지 봐요.', 'err'); __potato.toast('세 번째 알림', '', { label: '다시', run: () => { window.__again = (window.__again || 0) + 1; } }); }")
        P(page, "__potato.settings.set('imgSave', { ...(__potato.settings.get('imgSave') || {}), cap: { on: true, mb: 5, png: 'shrink' } })")
        bad = []
        for c in ['app.settings', 'file.saveCfg', 'file.exportDlg', 'sel.load', 'help.guide', 'help.errors']:
            P(page, "c => __potato.run(c)", c); page.wait_for_timeout(500)
            if not P(page, "!!document.querySelector('.dlg')"): bad.append((c, '창 없음')); continue
            r = P(page, HIT)
            if not r['n'] or r['hit'] or r['title'] or not all(r['act']) or not r['close'] or not r['inview']: bad.append((c, r))
            page.keyboard.press('Escape'); page.wait_for_timeout(200)
        ok(not bad, f'{w}x{hh}: 알림 셋이 떠 있어도 창의 탭·칸·단추·제목 글자를 가로채지 않고, 알림 단추와 ×는 눌려요', bad)
        # 설정 창의 탭을 실제로 눌러 봐요 (알림이 덮던 자리)
        P(page, "__potato.run('app.settings')"); page.wait_for_selector('.set-nav')
        page.click('.set-tab >> text=AI와 API'); page.wait_for_timeout(200)
        ok(P(page, "document.querySelector('.set-tab.on, .set-tab[aria-selected=\"true\"]') && document.querySelector('.set-tab.on, .set-tab[aria-selected=\"true\"]').textContent.includes('AI와 API')"), f"{w}x{hh}: 설정의 'AI와 API' 탭이 눌려요")
        b = page.locator('.toast-act >> text=다시')
        if b.count() and b.is_visible(): b.click(); page.wait_for_timeout(150)
        ok(P(page, "window.__again") == 1, f'{w}x{hh}: 창 제목 줄의 알림 단추를 누를 수 있어요', P(page, "window.__again"))
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
        ok(P(page, "!document.querySelector('.toasts.tuck') && [...document.querySelectorAll('.toast')].every(t => t.getBoundingClientRect().width > 0)"), f'{w}x{hh}: 창을 닫으면 접어 둔 알림이 다시 제자리에 다 보여요', P(page, TOASTS))
        ok(not page.errs, f'{w}: 오류 없음', page.errs); ctx.close()


# ---------------- 65·104·105 ----------------
def help65_104_105(br):
    ctx, page = start(br)
    page.keyboard.press('F1'); page.wait_for_selector('.help'); page.wait_for_timeout(200)
    rows = P(page, "[...document.querySelectorAll('.help-sec[data-sec=\"이번 판에 새로 생긴 것\"] tr')].map(tr => [tr.dataset.row, [...tr.querySelectorAll('.help-go button')].map(b => b.textContent)])")
    ok(len(rows) >= 10 and sum('자세히' in b for _, b in rows) >= 10, "'이번 판에 새로 생긴 것' 줄에 '자세히'가 있어요", rows)
    miss = []
    for name, btns in rows:
        if '자세히' not in btns: continue
        P(page, "() => document.querySelectorAll('.help-hit').forEach(x => x.classList.remove('help-hit'))")
        page.click(f'.help-sec[data-sec="이번 판에 새로 생긴 것"] tr[data-row="{name}"] >> text=자세히'); page.wait_for_timeout(120)
        r = P(page, "(() => { const tr = document.querySelector('.help-hit'), b = document.querySelector('.help'); if (!tr) return null; const y = tr.getBoundingClientRect().top - b.getBoundingClientRect().top; return [tr.closest('.help-sec').dataset.sec, tr.dataset.row, Math.round(y)]; })()")
        if not r or r[0] == '이번 판에 새로 생긴 것' or not (0 <= r[2] < 260): miss.append((name, r))
    ok(not miss, "'자세히'가 모두 아래의 자세한 설명 줄로 가서 밝게 보여요 (줄 이름이 바뀌면 여기서 잡아요)", miss)
    names = [n for n, _ in rows]
    ok('언어마다 대사' in names and '내 흰칠 모델' in names and '말마다 대사' not in names and '내 검열 모델' not in names, '새로 생긴 것의 이름이 바뀐 기능 이름과 같아요', names)
    # 104: 글 덩이 길이
    blocks = P(page, """() => [...document.querySelectorAll('.help td')].flatMap(td => [...td.childNodes].filter(x => x.nodeType === 3).map(x => ['글', td.parentElement.dataset.row, x.textContent.trim().length])
      .concat([...td.querySelectorAll('.help-more, .help-step')].map(x => [x.className, td.parentElement.dataset.row, x.textContent.replace(/^알아 둘 것 /, '').trim().length])))""")
    longest = sorted(blocks, key=lambda b: -b[2])[:3]
    ok(longest and longest[0][2] <= 280, '사용법의 글 덩이(앞 글·알아 둘 것·차례)가 모두 280자 아래예요', longest)
    n = P(page, "document.querySelectorAll('.help-sec[data-sec=\"컷 작업실\"] tr[data-row=\"대사 한꺼번에 넣기\"] .help-more, .help-sec[data-sec=\"컷 작업실\"] tr[data-row=\"대사 한꺼번에 넣기\"] .help-step').length")
    ok(n >= 3, "긴 '대사 한꺼번에 넣기' 설명은 여러 덩이로 나뉘어요", n)
    # 65: 지금 열 수 없으면 그 기능이 아는 까닭을
    page.keyboard.press('Escape'); P(page, PIC, [300, 200, 'k.png']); page.wait_for_function("__potato.state.project.canvases.length === 1")
    page.keyboard.press('F1'); page.wait_for_selector('.help')
    page.click('.help-sec[data-sec="이번 판에 새로 생긴 것"] tr[data-row="R2에 올릴 그림 준비"] >> text=열기'); page.wait_for_timeout(600)
    ts = P(page, TOASTS)
    ok(any('지금 열 수 없어요' in t and 'R2에서 그림을 가져와' in t for t in ts) and not any('그림판·페이지·장면이 있을 때' in t for t in ts), "'R2에 올릴 그림 준비'의 '열기'는 R2 그림이 없다는 까닭을 알려요", ts)
    # 105: 그림 저장 설정·내보내기 창
    P(page, "__potato.settings.set('imgSave', { ...(__potato.settings.get('imgSave') || {}), cap: { on: true, mb: 5, png: 'shrink' } })")
    P(page, "__potato.run('file.saveCfg')"); page.wait_for_selector('.dlg >> text=그림 저장 설정')
    vis = page.locator('.dlg-body').inner_text()
    ok('MB 이하 (파일 용량)' in vis and '자세히' in vis and '처음 그림을 연 폴더를 고르면' not in vis and '파일 이름 끝도 .webp' not in vis and 'NAI 정보(프롬프트 글)는 남지 않아요' in vis,
       "그림 저장 설정: 긴 설명은 접혀 있고 요점(NAI 정보가 남지 않는 것)은 보여요", vis[-500:])
    page.locator('.dlg .note-btn').first.click(); page.wait_for_timeout(100)
    vis2 = page.locator('.dlg-body').inner_text()
    ok(('처음 그림을 연 폴더를 고르면' in vis2 or '파일 이름 끝도 .webp' in vis2) and '접기' in vis2, "'자세히'를 누르면 그 자리에 펼쳐져요")
    page.keyboard.press('Escape'); page.wait_for_timeout(200)
    P(page, "__potato.run('file.exportDlg')"); page.wait_for_selector('.dlg >> text=그림판 내보내기')
    vis = page.locator('.dlg-body').inner_text()
    ok('PSD = 포토샵 파일' in vis and '레이어째 PSD로 내보내기' in vis and '여러 장이면 보관함의 폴더 모양' not in vis and '자세히' in vis, '내보내기 창: PSD 풀이가 있고 긴 설명은 접혀 있어요', vis[-400:])
    page.keyboard.press('Escape')
    ok(not page.errs, '오류 없음 (사용법·창)', page.errs); ctx.close()


# ---------------- 67 ----------------
BEAT = """() => { window.__gap = 0; let last = performance.now(); window.__beat = setInterval(() => { const n = performance.now(); window.__gap = Math.max(window.__gap, n - last); last = n; }, 10); }"""
STOP = "() => { clearInterval(window.__beat); return Math.round(window.__gap); }"
HASH = """() => { const cv = __potato.sel.sel.cv, d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let h = 2166136261 >>> 0; for (let i = 3; i < d.length; i += 4) h = Math.imul(h ^ d[i], 16777619) >>> 0; return h.toString(16); }"""


def sel67(br):
    ctx, page = start(br, 1366, 768)
    page.wait_for_function("__potato.image.selmore && __potato.sel")
    P(page, PIC, [800, 18000, '긴 그림.png']); page.wait_for_function("__potato.state.project.canvases.length === 1"); page.wait_for_timeout(500)
    S = "__potato.sel"
    P(page, f"() => {S}.selFor(__potato.store.canvasOf())")
    # 같은 결과: 바로 하는 셈(예전 길)과 일꾼 셈을 견줘요 (타원 + 네모, 넓히기 100)
    P(page, f"() => {{ {S}.selEllipse('new', 60, 600, 680, 16000); {S}.selRect('add', 10, 10, 200, 200); }}"); h0 = P(page, HASH); b0 = P(page, f"{S}.selBounds()")
    P(page, f"{S}.selGrow(100)"); want = (P(page, HASH), P(page, f"{S}.selBounds()")); P(page, f"{S}.selUndo()")
    ok(P(page, HASH) == h0, '바로 한 넓히기를 되돌리면 처음 모양이에요')
    # 창에서: 고르기 > 넓히기 100 (화면이 멈추는지 재요)
    P(page, "__potato.settings.set('room', 'image')"); P(page, BEAT)
    P(page, "__potato.run('sel.grow')"); page.wait_for_selector('.dlg >> text=고른 곳 넓히기')
    page.fill('.dlg input[type=number]', '100'); rev = P(page, f"{S}.sel.rev"); page.keyboard.press('Enter')
    page.wait_for_function(f"r => {S}.sel.rev !== r && !document.querySelector('.toast.busy')", arg=rev, timeout=60000); page.wait_for_timeout(150)
    gap = P(page, STOP)
    ok((P(page, HASH), P(page, f"{S}.selBounds()")) == want, '창에서 한 넓히기 100px 결과가 바로 한 셈과 같아요', want, P(page, f"{S}.selBounds()"))
    ok(gap < 300, f'800x18000 넓히기 100px 동안 화면이 0.3초 넘게 멈추지 않아요 (가장 길게 {gap}ms)', gap)
    P(page, "__potato.run('edit.undo')"); page.wait_for_timeout(200)
    ok(P(page, HASH) == h0 and P(page, f"{S}.selBounds()") == b0, '일꾼이 한 넓히기도 Ctrl+Z로 처음 모양으로 돌아가요', P(page, f"{S}.selBounds()"), b0)
    # 테두리 선 100 가운데·20 바깥: 같은 결과, 멈춤
    for w, at in [(100, 'mid'), (20, 'out')]:
        P(page, f"() => {{ {S}.selRect('new', 100, 100, 500, 17000); }}")
        exp = P(page, f"() => {{ const m = {S}.selStrokeMask({w}, '{at}'); return [m.x, m.y, m.cv.width, m.cv.height]; }}")
        n0 = P(page, "__potato.store.canvasOf().layers.length"); P(page, BEAT)
        r = P(page, f"() => __potato.image.selmore.strokeSel({{ w: {w}, color: '#000000', at: '{at}', layer: true }})")
        gap = P(page, STOP)
        got = P(page, "(() => { const c = __potato.store.canvasOf(), l = c.layers.at(-1); return [l.name, c.layers.length]; })()")
        m2 = P(page, f"async () => {{ const m = await {S}.selStrokeMaskAsync({w}, '{at}'); return m && m.cv ? [m.x, m.y, m.cv.width, m.cv.height] : String(m); }}")
        ok(r is True and got == ['테두리 선', n0 + 1] and m2 == exp, f'테두리 선 {w}px {at}: 일꾼 셈 결과가 같고 새 레이어로 그어져요', r, got, m2, exp)
        ok(gap < 300, f'800x18000 테두리 선 {w}px {at} 동안 화면이 0.3초 넘게 멈추지 않아요 (가장 길게 {gap}ms)', gap)
        P(page, "__potato.run('edit.undo')"); page.wait_for_timeout(200)
    # 번지게 50: 멈춤 (결과 범위는 바로 한 것과 같아요)
    P(page, f"() => {{ {S}.selRect('new', 100, 100, 500, 17000); }}"); P(page, BEAT)
    r = P(page, f"{S}.selFeatherAsync(50)"); gap = P(page, STOP); fb = P(page, f"{S}.selBounds()"); P(page, f"{S}.selUndo()")
    P(page, f"{S}.selFeather(50)"); fs = P(page, f"{S}.selBounds()")
    ok(r is True and fb == fs, '번지게 50px: 일꾼 셈 범위가 바로 한 것과 같아요', fb, fs)
    ok(gap < 300, f'800x18000 번지게 50px 동안 화면이 0.3초 넘게 멈추지 않아요 (가장 길게 {gap}ms)', gap)
    # 셈하는 동안 고른 곳이 바뀌면 결과를 버려요
    r = P(page, f"async () => {{ {S}.selRect('new', 100, 100, 500, 17000); const p = {S}.selGrowAsync(50); {S}.selRect('new', 0, 0, 50, 50); const r = await p; return [r, {S}.selBounds()]; }}")
    ok(r == ['stale', {'x': 0, 'y': 0, 'w': 50, 'h': 50}], '셈하는 동안 고른 곳을 바꾸면 옛 결과로 덮지 않아요', r)
    ok(not page.errs, '오류 없음 (고른 곳)', page.errs); ctx.close()


# ---------------- 75·76 ----------------
WRAP = """() => { const items = [...document.querySelectorAll('.mb-item, .switch-item')].filter(b => b.getBoundingClientRect().width > 0);
  const bad = items.filter(b => { const r = document.createRange(); r.selectNodeContents(b); return r.getClientRects().length > 1 || b.scrollWidth > b.clientWidth + 1; }).map(b => b.textContent);
  const s = document.querySelector('.room-switch').getBoundingClientRect(), g = document.querySelector('.top-gear').getBoundingClientRect();
  return { bad, over: document.querySelector('.top').scrollWidth - innerWidth, gear: g.right <= innerWidth + 0.5 && g.width > 0, mid: Math.round(s.left + s.width / 2 - innerWidth / 2) }; }"""


def screen75_76(br):
    ctx, page = start(br, 1366, 768)
    P(page, PIC, [600, 400, 'k.png']); page.wait_for_function("__potato.state.project.canvases.length === 1")
    P(page, "() => { __potato.state.project.name = '웹툰 3화 근육 형님 작업 원고 최종본'; __potato.store.emit(); }"); page.wait_for_timeout(200)
    bad = []
    for fs in [1, 1.3]:
        P(page, "v => __potato.settings.set('fontScale', v)", fs); P(page, "__potato.run('app.settings')"); page.wait_for_selector('.set-nav')
        page.click('.dlg >> text=' + ('보통' if fs == 1 else '아주 크게')); page.keyboard.press('Escape'); page.wait_for_timeout(150)
        for W in [900, 1024, 1100, 1152, 1199, 1280, 1366]:
            page.set_viewport_size({'width': W, 'height': 768})
            for room in ['image', 'cut', 'video', 'batch']:
                P(page, "r => __potato.settings.set('room', r)", room); page.wait_for_timeout(80)
                r = P(page, WRAP)
                if r['bad'] or r['over'] > 0 or not r['gear'] or (fs == 1 and W >= 1152 and abs(r['mid']) > 4): bad.append((fs, W, room, r))
    ok(not bad, '폭 900~1366, 글씨 1·1.3배: 메뉴·작업실 이름이 꺾이지 않고 위쪽 줄이 넘치지 않아요 (1152 이상 보통 글씨는 묶음이 가운데)', bad[:6])
    page.set_viewport_size({'width': 1366, 'height': 768}); P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(150)
    # 75: 바탕 글씨를 물려받는 글도 커져요
    FS = """() => { const f = e => e ? parseFloat(getComputedStyle(e).fontSize) : 0; const L = document.querySelector('.layer'); return { tab: f(document.querySelector('.set-tab')), title: f(document.querySelector('.dlg .choice-item b')), layer: f(L), label: f(document.querySelector('.dlg label.check')) }; }"""
    def sizes(v):
        P(page, "v => __potato.settings.set('fontScale', v)", v); P(page, "__potato.run('app.settings')"); page.wait_for_selector('.set-nav')
        page.click('.dlg >> text=' + ('보통' if v == 1 else '아주 크게')); page.wait_for_timeout(150); r = P(page, FS); page.keyboard.press('Escape'); page.wait_for_timeout(100); return r
    a, b = sizes(1), sizes(1.3)
    ok(all(a[k] and abs(b[k] / a[k] - 1.3) < 0.03 for k in a), "'아주 크게'면 설정 탭·고르기 제목·칸 글·레이어 이름도 1.3배예요", a, b)
    sizes(1)
    # 도구 단추에 이름
    P(page, "__potato.run('app.settings')"); page.wait_for_selector('.set-nav')
    page.click('.dlg label.check:has-text("도구 단추에 이름")'); page.keyboard.press('Escape'); page.wait_for_timeout(200)
    r = P(page, "(() => { const t = document.querySelector('.tools .tool[data-tool=\"move\"]'); return [getComputedStyle(t, '::after').content, Math.round(t.getBoundingClientRect().width), __potato.settings.get('toolNames')]; })()")
    ok(r[0] == '"옮기기"' and r[1] > 60 and r[2] is True, '설정에서 켜면 도구 단추 옆에 이름이 보여요', r)
    page.reload(); page.wait_for_function("window.__potato && __potato.store && __potato.image"); page.wait_for_timeout(300)
    ok(P(page, "document.documentElement.hasAttribute('data-names')"), '다시 켜도 도구 이름 보이기가 남아요')
    ok(not page.errs, '오류 없음 (화면)', page.errs); ctx.close()


def bin96(br):
    ctx, page = start(br)
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(200)
    P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
    P(page, PIC.replace('{ asNew: true }', '{ lib: true }'), [200, 100, 'k.png']); page.wait_for_timeout(500)   # 컷 작업실 보관함에 끌어 넣을 때와 같은 길
    ts = P(page, TOASTS)
    ok(any("'k.png' 그림을 보관함에 넣었어요" in t for t in ts) and not any("'k.png'을" in t for t in ts), "컷 작업실에서 한 장 넣으면 \"'k.png' 그림을 보관함에 넣었어요\"", ts)
    ok(not page.errs, '오류 없음 (보관함)', page.errs); ctx.close()


with sync_playwright() as pw:
    print('josa96_src', flush=True)
    try: josa96_src()
    except Exception as ex: ok(False, 'josa96_src 멈춤', repr(ex))
    br = pw.chromium.launch(channel='chrome')
    for f in (toast20, help65_104_105, sel67, screen75_76, bin96):
        print(f.__name__, flush=True)
        try: f(br)
        except Exception as ex: ok(False, f.__name__ + ' 멈춤', repr(ex))
    br.close()
if FAIL:
    print('틀림:', FAIL); sys.exit(1)
print('모두 통과')
