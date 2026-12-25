"""베타 17 검수 3차 (전체 화면·접근성·명령 찾기·사용법·문구 묶음): 20·75·76·96·105와 2차에서 새로 생긴 것 둘
20. 작은 창에서 알림을 한 줄로 접으면(가장 새 것 하나만) 가려진 오류 알림은 시간이 가지 않고 기다렸다가 다음에 보여요 (거의 못 보던 것).
    한 줄로 접힌 오류 알림도 눌러서 오류 기록을 열어요. 창 위·아래에 한 줄 놓을 곳이 있으면 창 제목 글자를 덮지 않고 창 밖에 둬요
75. JS로 적은 글씨 크기(그림판 수 '2 / 2', 보관함 찾기 줄 등)도 '아주 크게'면 1.3배
76. 폭 800~1366, 글씨 1·1.15·1.3배, 작업실 넷: 위쪽 줄이 넘치지 않고 설정·내보내기 단추가 창 안에, 메뉴 이름이 꺾이지 않고,
    작업실 묶음은 한가운데(860 이상). 모자라면 'Ctrl K' 안내가 '명령 찾기' 글자보다 먼저 빠져요. 설치판(창 단추 셋)도 단추가 창 안에
96. 숫자·판 이름·확장자 뒤 토씨: '1쪽으로 가기', '… × 1002가 됐어요', 'beta.19예요' 등 (소스에 고정 토씨가 남지 않았는지도)
105. 그림 저장 설정의 PNG 설명을 펼쳐도 '바꾸면'이 거듭 나오지 않아요
    python3 -I tests/b18_shellc.py"""
import json, re, subprocess, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / 'src'
PAGE = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []


def ok(c, what, *more):   # 하나가 틀려도 끝까지 보고 마지막에 한꺼번에 알려요
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:700] for m in more]), flush=True)
    if not c: FAIL.append(what)


def start(br, w=1366, hh=768):
    ctx = br.new_context(viewport={'width': w, 'height': hh}); page = ctx.new_page(); page.set_default_timeout(30000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.keys")
    return ctx, page


PIC = """async ([w, h, name, opt]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#888'; g.fillRect(0, 0, w, h); g.fillStyle = '#c33'; g.fillRect(10, 10, w / 3, h / 3);
  const b = await new Promise(r => c.toBlob(r)); await __potato.image.importFiles([new File([b], name, { type: 'image/png' })], opt || { asNew: true }); }"""
TOASTS = "[...document.querySelectorAll('.toast')].map(t => t.innerText)"
FONT = "v => { __potato.settings.set('fontScale', v); }"


# ---------------- 소스: 96·75 ----------------
def source_checks():
    js = """import { jo } from %s;
const cases = [['beta.19','이에요/예요','예요'],['2.0.0','이에요/예요','이에요'],['1002','이/가','가'],['1414','이/가','가'],['1000','이/가','이'],['1쪽','으로/로','으로'],['2쪽','으로/로','으로'],
  ['1.0','으로/로','으로'],['1.3','으로/로','으로'],['1.2','으로/로','로'],['720','으로/로','으로'],['1080','으로/로','으로'],['1366','으로/로','으로'],['512','이에요/예요','예요'],['05','이에요/예요','예요'],['07','이에요/예요','이에요'],
  ['png','이에요/예요','예요'],['jpeg','으로/로','으로'],['webp','으로/로','로'],['60','으로/로','으로'],['72','으로/로','로']];
console.log(JSON.stringify(cases.filter(([w, p, want]) => jo(w, p) !== want).map(([w, p]) => [w, p, jo(w, p)])));""" % json.dumps((SRC / 'core/josa.js').as_uri())
    r = subprocess.run(['node', '--input-type=module', '-e', js], capture_output=True, text=True, timeout=60)
    ok(r.returncode == 0 and r.stdout.strip() == '[]', '토씨 도구: 판 이름·숫자·확장자 끝소리 (beta.19예요, 1002가, 1쪽으로, 1.0으로)', r.stdout, r.stderr)
    # 숫자·크기·판 이름·확장자를 넣은 자리 바로 뒤에 고정 토씨를 붙인 꼴이 남지 않았는지 (검수 96의 다섯 곳과 같은 꼴)
    pat = re.compile(r"\$\{([^{}]*)\}(이에요|예요|으로|로|이|가|을|를|은|는)(?=[\s.,?!:)'`])")
    numish = re.compile(r"(^|[.\s(])(w|h|W|H|width|height|version|quality|gain|colors|fps|secs|mb|n|k|pg\.\w+|blob\.\w+)$|toFixed\(\d\)$|pad\([^()]*\)$|tag_name.*$|kinds\[\d\]$|^want$|\.name$")
    ALLOW = {('rooms/video.js', 'file'), ('ui/czlearn.js', 'who'), ('rooms/imgpsd.js', 'files[0].name'), ('rooms/cut.js', 'files[0].name'), ('main.js', 'k'), ('ui/bin.js', 'k'), ('main.js', 'mb')}   # 끝소리가 늘 같은 것 (단축키 이름·'…모델'·'3.2MB' 등)
    bad, px = [], []
    for f in sorted(SRC.rglob('*.js')):
        rel = f.relative_to(SRC).as_posix()
        if rel.startswith('legacy/'): continue
        for i, line in enumerate(f.read_text(encoding='utf-8').splitlines(), 1):
            if line.lstrip().startswith('//'): continue
            for m in pat.finditer(line):
                e = m.group(1).strip()
                if numish.search(e) and (rel, e) not in ALLOW: bad.append(f'{rel}:{i}: ${{{e}}}{m.group(2)}')
            for m in re.finditer(r"font-size:\s*\d+(?:\.\d+)?px", line): px.append(f'{rel}:{i}: {m.group(0)}')
    ok(not bad, '숫자·판 이름 뒤에 고정 토씨를 붙인 곳이 없어요 (${…h}이 됐어요, ${p.name}로 가기 꼴)', bad[:20])
    ok(not px, "JS에 적은 화면 글씨 크기가 모두 글씨 크기 설정(--fs)을 따라요 (font-size:12px 꼴이 남지 않아요)", px[:20])


# ---------------- 76 + 좁은 창 ----------------
TOP = """() => { const top = document.querySelector('.top'), t = top.getBoundingClientRect(), cs = getComputedStyle(top), s = document.querySelector('.room-switch').getBoundingClientRect();
  const vis = [...top.querySelectorAll('button')].filter(b => b.offsetParent && b.getBoundingClientRect().width > 0);
  const off = vis.filter(b => { const r = b.getBoundingClientRect(); return r.right > innerWidth + 0.5 || r.left < -0.5; }).map(b => (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 8));
  const wrap = [...document.querySelectorAll('.mb-item, .switch-item')].filter(b => { const r = document.createRange(); r.selectNodeContents(b); return r.getClientRects().length > 1 || b.scrollWidth > b.clientWidth + 1; }).map(b => b.textContent);
  const lab = document.querySelector('.pal-chip > .grow'), kbd = document.querySelector('.pal-chip > kbd'), shown = e => !!e && !!e.offsetParent && getComputedStyle(e).display !== 'none' && getComputedStyle(e).position !== 'absolute';
  const pl = document.querySelector('.sw-pill').getBoundingClientRect(), on = document.querySelector('.switch-item.on').getBoundingClientRect();
  const mid = (t.left + parseFloat(cs.paddingLeft) + t.right - parseFloat(cs.paddingRight)) / 2;
  return { off, wrap, over: top.scrollWidth - top.clientWidth, mid: Math.round((s.left + s.width / 2 - mid) * 10) / 10, gear: !!document.querySelector('.top-gear').offsetParent,
    lab: shown(lab) ? (lab.scrollWidth > lab.clientWidth + 0.5 ? 'cut' : 'ok') : 'hid', kbd: shown(kbd) ? (kbd.scrollWidth > kbd.clientWidth + 0.5 ? 'cut' : 'ok') : 'hid',
    name: !!document.querySelector('.proj-btn').offsetParent, pal: document.querySelector('.pal-chip').textContent.includes('명령 찾기'), pill: Math.round(Math.abs(pl.left - on.left) + Math.abs(pl.width - on.width)), fit: top.dataset.fit || '' }; }"""


def top76(br):
    ctx, page = start(br, 1366, 768)
    P(page, PIC, [300, 200, 'k.png']); page.wait_for_function("__potato.state.project.canvases.length === 1")
    P(page, "() => { __potato.state.project.name = '웹툰 3화 근육 형님 작업 원고 최종본'; __potato.store.emit(); }"); page.wait_for_timeout(200)
    bad, cut, wide = [], [], []
    for fs in [1, 1.15, 1.3]:
        P(page, FONT, fs); page.wait_for_timeout(100)
        for W in [800, 860, 872, 884, 900, 960, 1024, 1101, 1103, 1105, 1152, 1199, 1280, 1366]:
            page.set_viewport_size({'width': W, 'height': 768}); page.wait_for_timeout(60)
            for room in ['image', 'cut', 'video', 'batch']:
                P(page, "r => __potato.settings.set('room', r)", room); page.wait_for_timeout(230)
                r = P(page, TOP)
                if r['off'] or r['wrap'] or r['over'] > 0 or not r['gear'] or r['pill'] > 1 or (W >= 860 and abs(r['mid']) > 2): bad.append((fs, W, room, r))
                if r['lab'] == 'cut' or (r['kbd'] != 'hid' and r['lab'] != 'ok'): cut.append((fs, W, room, r['lab'], r['kbd']))
                if fs == 1 and W >= 1199 and (r['fit'] or not r['name']): wide.append((W, room, r['fit']))
    ok(not bad, '폭 800~1366, 글씨 1·1.15·1.3배, 작업실 넷: 위쪽 줄이 넘치지 않고 단추가 모두 창 안에, 메뉴가 꺾이지 않고, 작업실 묶음은 한가운데 (860 이상)', bad[:6])
    ok(not cut, "'명령 찾기' 글자가 잘리지 않아요: 자리가 모자라면 'Ctrl K' 안내가 먼저 빠지고, 그래도 모자라면 돋보기만 남아요", cut[:8])
    ok(not wide, '보통 글씨 1199 이상에서는 아무것도 줄이지 않아요 (작업 이름이 보여요)', wide[:6])
    # 860·1103(아주 크게): 예전에 설정 단추가 창 밖으로 밀리던 곳에서 실제로 눌러 봐요
    for fs, W in [(1, 860), (1.3, 1103)]:
        P(page, FONT, fs); page.set_viewport_size({'width': W, 'height': 768}); P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(250)
        g = P(page, "(() => { const r = document.querySelector('.top-gear').getBoundingClientRect(); return [r.left, r.right, r.top + r.height / 2, innerWidth]; })()")
        if g[1] <= g[3]: page.mouse.click((g[0] + g[1]) / 2, g[2]); page.wait_for_timeout(300)
        ok(g[1] <= g[3] and P(page, "!!document.querySelector('.set-nav')"), f'{W}px 글씨 {fs}배 이미지 작업실: 설정 단추가 창 안에 있고 눌러서 설정이 열려요', g)
        page.keyboard.press('Escape'); page.wait_for_timeout(150)
    # 명령 찾기 칩이 돋보기만 남아도 읽어 주는 이름은 '명령 찾기'
    P(page, FONT, 1); page.set_viewport_size({'width': 800, 'height': 600}); page.wait_for_timeout(250)
    r = P(page, "(() => { const c = document.querySelector('.pal-chip'); return [c.textContent.trim(), Math.round(c.getBoundingClientRect().width), document.querySelector('.top').dataset.fit || '']; })()")
    ok(r[0].startswith('명령 찾기') and r[1] <= 40, "800px: '명령 찾기'는 돋보기만 보여도 읽어 주는 이름이 남아요", r)
    page.click('.pal-chip'); page.wait_for_selector('.pal-dlg'); page.keyboard.press('Escape')
    # 작업 이름을 바꾸면 다시 재요 (짧은 이름은 1280 아주 크게에서도 보여요)
    P(page, FONT, 1.3); page.set_viewport_size({'width': 1280, 'height': 768}); P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(250)
    P(page, "() => { __potato.state.project.name = '웹툰'; __potato.store.emit(); }"); page.wait_for_timeout(250)
    r = P(page, TOP)
    ok(r['name'] and abs(r['mid']) <= 2 and not r['off'], '작업 이름을 짧게 바꾸면 다시 재서 이름을 보여 줘요', r)
    # 설치판처럼 오른쪽 끝에 창 단추 셋이 붙어도 (설치판 가장 작은 창 900)
    P(page, """() => { const end = document.querySelector('.top-side.end'), mk = c => { const b = document.createElement('button'); b.className = 'win-btn' + c; b.setAttribute('aria-label', '창 단추'); return b; };
      const g = document.createElement('span'); g.className = 'win-gap'; end.append(g, mk(''), mk(''), mk(' win-close')); }""")
    bad = []
    for fs in [1, 1.3]:
        P(page, FONT, fs)
        for W in [900, 1024, 1280, 1366]:
            page.set_viewport_size({'width': W, 'height': 768}); page.wait_for_timeout(120)
            for room in ['image', 'cut', 'video', 'batch']:
                P(page, "r => __potato.settings.set('room', r)", room); page.wait_for_timeout(200)
                r = P(page, TOP)
                if r['off'] or r['over'] > 0 or r['wrap'] or (W >= 1024 and abs(r['mid']) > 2): bad.append((fs, W, room, r))
    ok(not bad, '설치판처럼 창 단추가 붙어도 위쪽 줄 단추가 모두 창 안에 있고 (1024 이상은 묶음이 가운데)', bad[:6])
    ok(not page.errs, '오류 없음 (위쪽 줄)', page.errs); ctx.close()


# ---------------- 20 ----------------
HIT = """() => { const vis = t => { const r = t.getBoundingClientRect(); return r.width > 0 && getComputedStyle(t).display !== 'none'; }; const ts = [...document.querySelectorAll('.toast')].filter(vis).map(t => t.getBoundingClientRect()); const dd = [...document.querySelectorAll('.dlg')].at(-1);
  const hit = [...dd.querySelectorAll('button, input, select, textarea, h2, .set-tab, a, label')].filter(b => { const r = b.getBoundingClientRect(); if (!r.width || !r.height) return false; const cx = r.left + r.width / 2, cy = r.top + r.height / 2; if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) return false; const e = document.elementFromPoint(cx, cy); return e && e.closest('.toast'); }).map(b => b.tagName + ':' + (b.textContent || '').trim().slice(0, 14));
  const h2 = dd.querySelector('.dlg-head h2'), g = document.createRange(); let title = false; if (h2 && h2.textContent) { g.selectNodeContents(h2); const r = g.getBoundingClientRect(); title = ts.some(t => t.left < r.right && t.right > r.left && t.top < r.bottom && t.bottom > r.top); }
  return { n: ts.length, hit, title, tuck: document.querySelector('.toasts').classList.contains('tuck'), inview: ts.every(t => t.top >= 0 && t.bottom <= innerHeight && t.left >= 0 && t.right <= innerWidth) }; }"""
SHOWN = "[...document.querySelectorAll('.toast')].filter(t => t.getClientRects().length).map(t => [t.innerText, t.dataset.more || ''])"


def toast20(br):
    # 오류 알림 뒤에 보통 알림이 곧바로 와도, 오류 알림은 기다렸다가 다음에 제 시간만큼 보여요
    ctx, page = start(br, 900, 700)
    P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())"); page.mouse.move(5, 690)
    P(page, "__potato.run('help.guide')"); page.wait_for_selector('.help'); page.wait_for_timeout(300)
    P(page, "() => { __potato.toastErr('저장하지 못했어요: 폴더에 쓸 권한이 없어요. 다른 폴더를 골라 주세요.'); setTimeout(() => __potato.toast('설정을 바꿨어요.'), 300); }")
    page.wait_for_timeout(800)
    s0 = P(page, SHOWN)
    ok(P(page, "document.querySelector('.toasts').classList.contains('tuck')") and s0 == [['설정을 바꿨어요.', '+1']], "작은 창(사용법): 가장 새 알림 하나만 한 줄로, 앞에 기다리는 알림 수 '+1'", s0)
    seen = []
    for _ in range(18):
        page.wait_for_timeout(500); seen.append([t for t, _ in P(page, SHOWN)])
    err_on = [i for i, v in enumerate(seen) if any('권한' in t for t in v)]
    ok(len(err_on) >= 8, '새 알림이 사라진 뒤 오류 알림이 적어도 4초는 보여요 (가려진 동안 시간이 가지 않아요)', seen)
    page.keyboard.press('Escape'); ctx.close()
    # 한 줄로 접힌 오류 알림을 누르면 오류 기록이 열려요 (창 제목 줄에서도)
    ctx, page = start(br, 900, 700)
    P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
    P(page, "__potato.run('help.guide')"); page.wait_for_selector('.help'); page.wait_for_timeout(300)
    P(page, "() => __potato.toastErr('저장하지 못했어요: 폴더에 쓸 권한이 없어요. 다른 폴더를 골라 주세요.')"); page.wait_for_timeout(400)
    r = P(page, HIT)
    ok(r['tuck'] and r['n'] == 1 and not r['hit'] and not r['title'] and r['inview'], '오류 알림이 창 제목 줄에 접혀도 창의 단추·탭·제목을 가리지 않아요', r)
    b = P(page, "(() => { const t = [...document.querySelectorAll('.toast.err')].find(t => t.getClientRects().length); const r = t.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")
    page.mouse.click(b[0], b[1]); page.wait_for_timeout(400)
    ok(P(page, "[...document.querySelectorAll('.dlg h2')].some(h => h.textContent.includes('오류 기록'))"), '한 줄로 접힌 오류 알림을 누르면 오류 기록이 열려요', P(page, "[...document.querySelectorAll('.dlg h2')].map(h => h.textContent)"))
    ok(not page.errs, '오류 없음 (알림)', page.errs); ctx.close()
    # 저장한 고른 곳 불러오기 (작은 창): 창 위·아래에 한 줄 놓을 곳이 있으면 제목 글자를 덮지 않아요
    for w, hh in [(900, 700), (800, 600)]:
        ctx, page = start(br, w, hh)
        P(page, PIC, [400, 300, 'k.png', None]); page.wait_for_function("__potato.state.project.canvases.length === 1"); page.wait_for_timeout(300)
        P(page, "() => { __potato.sel.selFor(__potato.store.canvasOf()); __potato.sel.selRect('new', 10, 10, 100, 100); }")
        P(page, "async () => { await __potato.image.selmore.saveSel('가'); }"); page.wait_for_timeout(200)
        P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
        P(page, PIC, [400, 300, 'k.png', None]); page.wait_for_timeout(700)
        P(page, "() => { __potato.toastErr('두 번째 시험 알림이에요. 저장하지 못했어요: 폴더에 쓸 권한이 없어요. 다른 폴더를 골라 주세요.'); __potato.toast('세 번째 알림이에요', '', { label: '다시', run: () => { window.__acted = (window.__acted || 0) + 1; } }); }")
        P(page, "__potato.run('sel.load')"); page.wait_for_selector('.dlg >> text=저장한 고른 곳 불러오기'); page.wait_for_timeout(500)
        r = P(page, HIT)
        ok(r['n'] >= 1 and not r['hit'] and not r['title'] and r['inview'], f'{w}x{hh} 저장한 고른 곳 불러오기: 알림이 제목 글자와 단추를 덮지 않아요', r)
        bb = page.locator('.toast-act >> text=다시')
        if bb.count() and bb.is_visible(): bb.click(); page.wait_for_timeout(200)
        ok(P(page, "window.__acted") == 1 and P(page, "!!document.querySelector('.dlg')"), f'{w}x{hh}: 한 줄 알림의 단추를 누를 수 있고 창은 그대로예요', P(page, "window.__acted"))
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
        ok(P(page, "!document.querySelector('.toasts.tuck') && [...document.querySelectorAll('.toast')].every(t => t.getClientRects().length)"), f'{w}x{hh}: 창을 닫으면 기다리던 알림이 다 보여요', P(page, TOASTS))
        ok(not page.errs, f'{w}: 오류 없음', page.errs); ctx.close()


# ---------------- 75·96·105 (화면) ----------------
def screen75_96_105(br):
    ctx, page = start(br, 1366, 768)
    P(page, PIC, [300, 200, 'a.png']); P(page, PIC, [320, 200, 'b.png']); page.wait_for_function("__potato.state.project.canvases.length === 2"); page.wait_for_timeout(300)
    page.fill('.bin-find input', 'png'); page.wait_for_timeout(400)
    FS = "() => { const f = s => { const e = document.querySelector(s); return e ? parseFloat(getComputedStyle(e).fontSize) : 0; }; return { count: f('.doc-count'), hits: f('.bin-hits'), body: f('.mb-item') }; }"
    a = P(page, FS); P(page, FONT, 1.3); page.wait_for_timeout(250); b = P(page, FS); P(page, FONT, 1); page.wait_for_timeout(150)
    ok(a['count'] and a['hits'] and abs(b['count'] / a['count'] - 1.3) < 0.03 and abs(b['hits'] / a['hits'] - 1.3) < 0.03, "'아주 크게'면 그림판 수 '2 / 2'와 보관함 찾기 줄 글씨도 1.3배예요", a, b)
    page.fill('.bin-find input', ''); page.wait_for_timeout(200)
    # 105: 펼친 PNG 설명에 '바꾸면'이 한 번만
    P(page, "__potato.settings.set('imgSave', { ...(__potato.settings.get('imgSave') || {}), cap: { on: true, mb: 5, png: 'shrink' } })")
    P(page, "__potato.run('file.saveCfg')"); page.wait_for_selector('.dlg >> text=그림 저장 설정')
    page.locator('.dlg .note-btn').first.click(); page.wait_for_timeout(100)
    note = P(page, "(() => { const b = document.querySelector('.dlg .note-btn'); return b.closest('.note-fold').textContent; })()")
    ok(note.count('바꾸면') == 1 and '.webp·.jpg로 바뀌어요' in note, "그림 저장 설정: 펼친 PNG 설명에 '바꾸면'이 거듭 나오지 않아요", note)
    page.keyboard.press('Escape'); page.wait_for_timeout(200)
    # 96: 컷 작업실 — 페이지 한눈에 보기 '1쪽으로 가기', 세로로 자동 배치 '… × 1002가 됐어요'
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(300); P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(300)
    P(page, "__potato.run('cut.overview')"); page.wait_for_selector('.cut-over-pic')
    tips = P(page, "[...document.querySelectorAll('.cut-over-pic')].map(b => b.title)")
    names = P(page, "__potato.state.project.pages.map(p => p.name)")
    ok(tips and all(re.search(r'쪽으로 가기$', t) for t in tips if '쪽' in t) and any('쪽' in n for n in names), "페이지 한눈에 보기: 'N쪽' 페이지는 'N쪽으로 가기'", tips, names)
    page.keyboard.press('Escape'); page.wait_for_timeout(200)
    pw = P(page, "__potato.state.project.pages.find(p => p.id === __potato.state.project.activePage).w")
    P(page, PIC, [pw, 1002, 'tall.png', {'lib': True}]); page.wait_for_timeout(500)
    P(page, "() => { const m = __potato.state.project.media.find(m => m.name === 'tall.png'); __potato.picked.clear(); __potato.picked.add(m.id); __potato.emit(); }"); page.wait_for_timeout(200)
    P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
    P(page, "__potato.run('cut.stack')"); page.wait_for_selector('.dlg >> text=배치하기')
    page.fill('.dlg input[aria-label="컷 사이 간격"]', '0'); page.dispatch_event('.dlg input[aria-label="컷 사이 간격"]', 'change')
    page.click('.dlg-foot >> text=배치하기'); page.wait_for_timeout(600)
    t = [x for x in P(page, TOASTS) if '쌓았어요' in x]
    m = re.search(r'× (\d+)(이|가) 됐어요', t[0]) if t else None
    want = (lambda n: '가' if n[-1] in '2459' and not n.endswith('0') else '이')(m.group(1)) if m else None
    ok(m and m.group(2) == want, "세로로 자동 배치: '페이지는 W × H가/이 됐어요'의 토씨가 높이 끝소리에 맞아요", t)
    ok(m and m.group(1).endswith(('2', '4', '5', '9')), "(시험 준비) 높이가 '가'로 끝나는 수예요", t)
    ok(not page.errs, '오류 없음 (화면)', page.errs); ctx.close()


with sync_playwright() as pw:
    print('source_checks', flush=True)
    try: source_checks()
    except Exception as ex: ok(False, 'source_checks 멈춤', repr(ex))
    br = pw.chromium.launch(channel='chrome')
    for f in (screen75_96_105, toast20, top76):
        print(f.__name__, flush=True)
        try: f(br)
        except Exception as ex: ok(False, f.__name__ + ' 멈춤', repr(ex))
    br.close()
if FAIL:
    print('틀림:', FAIL); sys.exit(1)
print('모두 통과')
