"""베타 15 검수 17·18번: 고른 곳 다루기와 같은 그림 알림
17. 넓히기·좁히기를 px로(마지막 값 기억, 그림판 가장자리도 좁혀요), 가장자리 번지게, 고른 곳 저장·불러오기(새로·더하기·빼기·겹친 곳만,
    덮어쓰기·지우기·되돌리기, 다시 켜도 남고, 그림판을 자르면 따라가요), 테두리 선 긋기(바깥쪽·가운데·안쪽, 새 레이어·고른 레이어, 레이어 그림 넓히기,
    잠긴 레이어, 되돌리기 한 번), 위쪽 줄 '다듬기 ▾', 명령 찾기
18. 보관함에 넣을 때 같은 그림을 한 번 묻기(건너뛰기 기본·그래도 넣기·Esc), 지문(SHA-256) 적어 두기, 예전 그림은 그때 세어 적기, 틀린 지문은 안 쓰기,
    안 보이는 그림·한 번에 넣는 것끼리는 묻지 않기, ZIP·R2 가져오기, 이미지 작업실에서 열 때는 있는 그림을 그대로(그래도 새로 넣기), 수천 장이어도 빠르게
    python3 -I tests/selpic.py"""
import importlib.util, io, os, sys, tempfile, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image

HERE = Path(__file__).resolve().parent
PAGE = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []


def ok(c, what, *more):   # 하나가 틀려도 끝까지 보고 마지막에 한꺼번에 알려요
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:500] for m in more]), flush=True)
    if not c: FAIL.append(what)


def start(pw):
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(20000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.image.selmore && __potato.sel && __potato.dupes && __potato.keys")
    return br, page


AC = "__potato.store.canvasOf()"
B = "__potato.sel.selBounds()"
A = "((x, y) => __potato.sel.sel.cv.getContext('2d').getImageData(x, y, 1, 1).data[3])"   # 고른 곳 투명도
PIX = """async ([x, y]) => { const c = __potato.store.canvasOf(), f = await __potato.image.flatten(c); return [...f.getContext('2d').getImageData(x, y, 1, 1).data]; }"""
HL = "__potato.store.history.items.map(x => x.label)"
PIC = """async ([w, h, color, name, how]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, w, h);
  const b = await new Promise(r => c.toBlob(r)); await __potato.image.importFiles([new File([b], name, { type: 'image/png' })], how); }"""
box = lambda x, y, w, h: {'x': x, 'y': y, 'w': w, 'h': h}
red = lambda p: p[0] > 200 and p[1] < 60 and p[2] < 60
toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | ')")


def sel17(pw):
    br, page = start(pw)
    P(page, PIC, [400, 300, '#cccccc', '바탕.png', {'asNew': True}]); page.wait_for_function("__potato.state.project.canvases.length === 1")
    P(page, "() => __potato.sel.selFor(" + AC + ")")
    rect = lambda x, y, w, h: P(page, "([x, y, w, h]) => __potato.sel.selRect('new', x, y, w, h)", [x, y, w, h])
    # --- 넓히기·좁히기 (px를 정하고 기억해요) ---
    rect(100, 100, 100, 50)
    P(page, "__potato.run('sel.grow')"); page.wait_for_selector('.dlg >> text=고른 곳 넓히기')
    ok(page.input_value('.dlg input[type=number]') == '4', '넓히기 창의 처음 값은 4px')
    page.fill('.dlg input[type=number]', '10'); page.click('.dlg-foot >> text=넓히기'); page.wait_for_timeout(100)
    ok(P(page, B) == box(90, 90, 120, 70), '10px 넓히면 네 둘레가 정확히 10px씩 넓어져요', P(page, B))
    ok(P(page, A + "(90, 125)") == 255 and P(page, A + "(89, 125)") == 0 and P(page, A + "(90, 90)") == 0, '넓힌 곳은 또렷하고 모서리는 둥글어요')
    P(page, "__potato.run('sel.grow')"); page.wait_for_selector('.dlg >> text=고른 곳 넓히기')
    ok(page.input_value('.dlg input[type=number]') == '10', '다시 열면 마지막에 쓴 10px이 들어 있어요')
    page.keyboard.press('Escape'); page.wait_for_timeout(80); ok(P(page, B) == box(90, 90, 120, 70), 'Esc로 닫으면 그대로예요')
    rect(100, 100, 100, 50); P(page, "__potato.run('sel.shrink')"); page.wait_for_selector('.dlg >> text=고른 곳 좁히기')
    page.fill('.dlg input[type=number]', '20'); page.keyboard.press('Enter'); page.wait_for_timeout(100)
    ok(P(page, B) == box(120, 120, 60, 10), '20px 좁히면 네 둘레가 20px씩 줄어요 (Enter로도)', P(page, B))
    P(page, "__potato.sel.selAll()"); P(page, "__potato.sel.selGrow(-10)")
    ok(P(page, B) == box(10, 10, 380, 280), '모두 고르기에서 좁히면 그림판 가장자리도 줄어요', P(page, B))
    rect(100, 100, 100, 50); P(page, "__potato.sel.selGrow(-30)")
    ok(not P(page, "__potato.sel.sel.any"), '너무 많이 좁히면 고른 곳이 없어져요')
    P(page, "__potato.sel.selUndo()"); ok(P(page, B) == box(100, 100, 100, 50), '고른 곳 되돌리기로 돌아와요')
    # --- 가장자리 번지게 ---
    P(page, "__potato.run('sel.feather')"); page.wait_for_selector('.dlg >> text=고른 곳 가장자리 번지게')
    ok(page.input_value('.dlg input[type=number]') == '8', '번지게 창의 처음 값은 8px')
    page.click('.dlg-foot >> text=번지게 하기'); page.wait_for_timeout(100)
    e, mid, far = P(page, A + "(100, 125)"), P(page, A + "(150, 125)"), P(page, A + "(80, 125)")
    ok(40 < e < 220 and mid == 255 and far == 0, '가장자리만 서서히 흐려져요', e, mid, far)
    P(page, "__potato.sel.selUndo()"); ok(P(page, A + "(100, 125)") == 255, '되돌리면 또렷한 가장자리로')
    # --- 저장·불러오기 ---
    S = "__potato.image.selmore"
    rect(50, 50, 100, 100); ok(P(page, f"{S}.saveSel('A')") is True, "이름 'A'로 저장해요")
    sv = P(page, AC + ".sels"); ok(len(sv) == 1 and sv[0]['name'] == 'A' and P(page, HL)[-1] == '고른 곳 저장: A', '그림판에 남고 되돌리기 한 칸이 생겨요', sv)
    ok(P(page, "id => { const m = __potato.state.project.media.find(m => m.id === id); return !!(m && m.hidden); }", sv[0]['mid']), '고른 곳 그림은 보관함에 안 보이는 그림이에요')
    for op, want in [('int', box(100, 100, 50, 50)), ('add', box(50, 50, 150, 150)), ('new', box(50, 50, 100, 100))]:
        rect(100, 100, 100, 100); P(page, f"o => {S}.loadSel('A', o)", op); ok(P(page, B) == want, f'불러오기 {op}', P(page, B))
    rect(100, 100, 100, 100); P(page, f"{S}.loadSel('A', 'sub')")
    ok(P(page, A + "(120, 120)") == 0 and P(page, A + "(170, 170)") == 255 and P(page, A + "(170, 120)") == 255, '불러오기 빼기')
    rect(100, 100, 100, 100); P(page, "__potato.run('sel.load')"); page.wait_for_selector('.dlg >> text=저장한 고른 곳 불러오기')
    ok(page.is_checked('.dlg input[name=selpick]'), '창에 저장한 것이 골라져 있어요')
    page.click('.dlg label.choice-item:has-text("겹친 곳만")'); page.click('.dlg-foot >> text=불러오기'); page.wait_for_timeout(150)
    ok(P(page, B) == box(100, 100, 50, 50) and P(page, "__potato.settings.get('selOpt').loadHow") == 'int', '창에서 겹친 곳만 불러오고 그 방법을 기억해요', P(page, B))
    rect(0, 0, 40, 40); P(page, f"() => {{ window.__sv = {S}.saveSel('A'); }}"); page.wait_for_selector('.dlg >> text=같은 이름이 있어요'); page.click('.dlg-foot >> text=덮어쓰기'); page.wait_for_timeout(150)
    sv2 = P(page, AC + ".sels"); ok(len(sv2) == 1 and sv2[0]['mid'] != sv[0]['mid'], '같은 이름은 물어보고 덮어써요')
    P(page, "__potato.run('sel.save')"); page.wait_for_selector('.dlg >> text=고른 곳 저장')
    ok(page.input_value('.dlg input.text') == '고른 곳 2', '새 이름이 먼저 들어 있어요'); page.keyboard.press('Enter'); page.wait_for_function(AC + ".sels.length === 2")
    P(page, "__potato.run('sel.load')"); page.wait_for_selector('.dlg >> text=저장한 고른 곳 불러오기')
    page.click('.dlg label.choice-item:has-text("고른 곳 2")'); page.click('.dlg-foot >> text=지우기'); page.wait_for_selector('.dlg >> text=저장한 고른 곳 지우기')
    page.click('.dlg-foot >> text=지우기'); page.wait_for_function(AC + ".sels.length === 1")
    P(page, "__potato.run('edit.undo')"); page.wait_for_timeout(250); ok(len(P(page, AC + ".sels")) == 2, '지운 것은 Ctrl+Z로 돌아와요')
    P(page, "__potato.run('edit.redo')"); page.wait_for_timeout(250); ok([s['name'] for s in P(page, AC + ".sels")] == ['A'], '다시 하면 다시 지워져요')
    # 다시 켜도 남아요 (그림 파일은 정리해도 지워지지 않아요)
    P(page, "__potato.tidy()"); P(page, "__potato.store.saveSure()"); page.reload(); page.wait_for_function("window.__potato && __potato.image && __potato.image.selmore && __potato.sel && __potato.state.project.canvases.length === 1")
    page.wait_for_timeout(300)
    ok([s['name'] for s in P(page, AC + ".sels")] == ['A'], '다시 켜도 저장한 고른 곳이 있어요')
    P(page, "() => __potato.sel.selFor(" + AC + ")"); ok(P(page, f"{S}.loadSel('A', 'new')") is True and P(page, B) == box(0, 0, 40, 40), '다시 켠 뒤에도 불러와요', P(page, B))
    # 그림판을 자르면 따라가요
    rect(10, 20, 300, 200); P(page, "__potato.run('sel.crop')"); page.wait_for_function(AC + ".w === 300")
    rect(100, 100, 50, 50); P(page, f"{S}.saveSel('B')")
    P(page, "__potato.sel.selNone()"); P(page, f"{S}.loadSel('A', 'new')")
    ok(P(page, B) == box(0, 0, 30, 20) and P(page, AC + ".sels")[0]['cw'] == 300, '자른 그림판에서도 같은 자리를 골라요', P(page, B))
    # --- 테두리 선 긋기 ---
    n0, h0 = len(P(page, AC + ".layers")), len(P(page, HL))
    P(page, "() => { __potato.state.project.sel = null; }"); rect(50, 50, 100, 80)
    ok(P(page, f"{S}.strokeSel({{ w: 6, color: '#ff0000', at: 'out' }})") is True, '고른 레이어가 없으면 새 레이어에 그어요')
    L = P(page, AC + ".layers")
    ok(len(L) == n0 + 1 and L[-1]['name'] == '테두리 선' and L[-1]['paint'] and len(P(page, HL)) == h0 + 1 and P(page, HL)[-1] == '고른 곳 테두리 선 긋기', '새 레이어 하나, 되돌리기 한 칸', [x['name'] for x in L])
    ok(red(P(page, PIX, [47, 90])) and red(P(page, PIX, [44, 90])) and not red(P(page, PIX, [43, 90])) and not red(P(page, PIX, [50, 90])), '바깥쪽 6px에만 선이 있어요', P(page, PIX, [47, 90]), P(page, PIX, [43, 90]))
    P(page, "__potato.run('edit.undo')"); page.wait_for_timeout(250); ok(len(P(page, AC + ".layers")) == n0, 'Ctrl+Z 한 번이면 선이 사라져요')
    P(page, PIC, [40, 40, '#0000ff', '스티커.png', {'toCanvas': True}]); page.wait_for_function(AC + ".layers.length === %d" % (n0 + 1))
    st = P(page, AC + ".layers.at(-1)"); x0, y0 = round(st['x']), round(st['y'])
    rect(x0, y0, 40, 40); ok(P(page, f"{S}.strokeSel({{ w: 5, color: '#00ff00', at: 'out' }})") is True, '고른 그림 레이어에 그어요')
    st2 = P(page, AC + ".layers.at(-1)"); m2 = P(page, "id => __potato.state.project.media.find(m => m.id === id)", st2['mediaId'])
    ok(len(P(page, AC + ".layers")) == n0 + 1 and (m2['w'], m2['h']) == (50, 50) and (round(st2['x']), round(st2['y'])) == (x0 - 5, y0 - 5), '선이 밖으로 나가면 레이어 그림을 넓혀요', m2['w'], m2['h'], st2['x'], st2['y'])
    g = P(page, PIX, [x0 - 3, y0 + 20]); ok(g[1] > 200 and g[0] < 60, '넓힌 곳에 선이 그려져요', g)
    P(page, "() => { const c = " + AC + "; c.layers.at(-1).locked = true; }"); h1 = len(P(page, HL))
    ok(P(page, f"{S}.strokeSel({{ w: 5, color: '#00ff00', at: 'out' }})") is False and len(P(page, HL)) == h1 and '잠긴 레이어' in toasts(page), '잠긴 레이어에는 긋지 않아요')
    P(page, "() => { const l = " + AC + ".layers.at(-1); l.locked = false; l.visible = false; }")   # 검토에서 더한 것: 숨긴 레이어에 그으면 아무것도 안 보여요
    ok(P(page, f"{S}.strokeSel({{ w: 5, color: '#00ff00', at: 'out' }})") is False and len(P(page, HL)) == h1 and '숨긴 레이어' in toasts(page), '숨긴 레이어에는 긋지 않아요')
    P(page, "() => { const l = " + AC + ".layers.at(-1); l.visible = true; l.locked = true; }")
    # 창에서: 안쪽, 색, 고른 바탕 레이어에
    P(page, "() => { const c = " + AC + "; c.layers.at(-1).locked = false; __potato.state.project.sel = c.layers[0].id; }"); base0 = P(page, AC + ".layers[0].mediaId")
    rect(60, 60, 80, 60); P(page, "__potato.run('sel.stroke')"); page.wait_for_selector('.dlg >> text=고른 곳 테두리 선 긋기')
    page.fill('.dlg input[type=number]', '3'); page.fill('.dlg input[type=color]', '#ff0000'); page.click('.dlg label.choice-item:has-text("안쪽")')
    ok(not page.is_checked('.dlg input[type=checkbox]'), '고른 레이어가 있으면 그 레이어에 긋는 게 기본이에요')
    page.click('.dlg-foot >> text=선 긋기'); page.wait_for_function("id => __potato.store.canvasOf().layers[0].mediaId !== id", arg=base0)
    ok(red(P(page, PIX, [60, 90])) and red(P(page, PIX, [62, 90])) and not red(P(page, PIX, [63, 90])) and not red(P(page, PIX, [59, 90])), '안쪽 3px에 선이 있어요')
    ok(P(page, "__potato.settings.get('selOpt').stroke") == {'w': 3, 'color': '#ff0000', 'at': 'in', 'layer': False}, '굵기·색·자리를 기억해요', P(page, "__potato.settings.get('selOpt').stroke"))
    rect(60, 60, 80, 60); P(page, f"{S}.strokeSel({{ w: 4, color: '#ff0000', at: 'mid', layer: true }})")
    ok(red(P(page, PIX, [58, 100])) and red(P(page, PIX, [61, 100])) and not red(P(page, PIX, [57, 100])) and not red(P(page, PIX, [64, 100])) and [l['name'] for l in P(page, AC + ".layers")][1] == '테두리 선', '가운데: 경계에 반씩 걸쳐요 (고른 레이어 바로 위 새 레이어에)', [l['name'] for l in P(page, AC + ".layers")])
    # 위쪽 줄 단추·메뉴, 명령 찾기
    P(page, "__potato.run('tool.rect')"); page.wait_for_timeout(200)
    P(page, "[...document.querySelectorAll('.optbar button')].find(b => b.textContent === '다듬기 ▾').click()"); page.wait_for_selector('.menu >> text=고른 곳 테두리 선 긋기…')
    mt = page.locator('.menu').inner_text(); ok(all(t in mt for t in ['고른 곳 넓히기…', '고른 곳 좁히기…', '고른 곳 가장자리 번지게…', '고른 곳 저장…', '저장한 고른 곳 불러오기…', 'B']), "위쪽 줄 '다듬기 ▾'에 모두 있어요", mt)
    page.keyboard.press('Escape')
    found = P(page, "q => __potato.cmds().filter(c => c.title && (c.title + (c.words || '')).replace(/\\s+/g, '').includes(q)).map(c => c.id)", '테두리')
    ok('sel.stroke' in found and P(page, "__potato.cmds().filter(c => c.menu === '고르기').map(c => c.id).filter(id => ['sel.grow', 'sel.shrink', 'sel.feather', 'sel.stroke', 'sel.save', 'sel.load'].includes(id)).length") == 6, '고르기 메뉴와 명령 찾기에 있어요', found)
    # 큰 그림판에서도 금방 (4000×6000의 큰 타원)
    t = P(page, """() => { const S = __potato.sel; S.selFor({ id: 'big', w: 4000, h: 6000 }); S.selEllipse('new', 500, 500, 3000, 5000); let t = performance.now(); S.selGrow(30); const g = performance.now() - t; t = performance.now(); S.selStrokeMask(20, 'mid'); return [g, performance.now() - t, S.selBounds()]; }""")
    print('    큰 그림판: 넓히기 %.0fms, 테두리 선 %.0fms' % (t[0], t[1]))
    ok(t[2] == box(470, 470, 3060, 5060) and t[0] < 8000 and t[1] < 12000, '큰 그림판도 정확하고 멈춘 듯 오래 걸리지 않아요', t)
    P(page, "() => __potato.sel.selFor(" + AC + ")")
    # 검토에서 더한 것: 수평 맞추기(빈 모서리 잘라내기)는 각도를 고칠 때마다 처음 모양에서 다시 잘라요. 저장한 고른 곳이 그때마다 밀리면 안 돼요
    sv0 = [(s['name'], s['x'], s['y'], s['cw'], s['ch']) for s in P(page, AC + ".sels")]; w0 = P(page, AC + ".w")
    P(page, "() => __potato.settings.set('level', { fill: 'crop' })"); P(page, "__potato.run('canvas.level')"); page.wait_for_selector('input[aria-label="기울기 (도)"]')
    for d in ['12', '16', '14']:
        page.fill('input[aria-label="기울기 (도)"]', d); page.dispatch_event('input[aria-label="기울기 (도)"]', 'change'); page.wait_for_timeout(250)
    sv1 = [(s['name'], s['x'], s['y'], s['cw'], s['ch']) for s in P(page, AC + ".sels")]
    ok(P(page, AC + ".w") < w0 and sv1 == sv0, '수평 맞추기 각도를 여러 번 고쳐도 저장한 고른 곳이 밀리지 않아요 (불러올 때 어긋난다고 알려요)', w0, sv0, sv1)
    P(page, "() => __potato.sel.selFor(" + AC + ")"); P(page, f"{S}.loadSel('A', 'new')"); ok('자리가 어긋날 수 있어요' in toasts(page), '크기가 달라진 그림판에서 불러오면 알려요', toasts(page))
    ok(not page.errs, '오류 없음', page.errs); br.close()


def png(path, w, h, rgb):
    Image.new('RGB', (w, h), rgb).save(path); return str(path)


def dup18(pw):
    D = Path(tempfile.mkdtemp(prefix='selpic-'))
    a, b, c, d, e = [png(D / n, w, 20, col) for n, w, col in [('a.png', 30, (220, 30, 30)), ('b.png', 30, (30, 200, 30)), ('c.png', 40, (30, 30, 220)), ('d.png', 50, (200, 200, 30)), ('e.png', 60, (30, 200, 200))]]
    (D / 'a 사본').mkdir(); a2 = D / 'a 사본' / 'a 다른 이름.png'; a2.write_bytes(Path(a).read_bytes())
    br, page = start(pw)
    MEDIA = "__potato.state.project.media.filter(m => !m.hidden)"
    def add(files):
        with page.expect_file_chooser() as fc: P(page, "document.querySelector('[aria-label=\"그림 넣기\"]').click()")
        fc.value.set_files([str(f) for f in files])
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_selector('[aria-label="그림 넣기"]')
    add([a, b]); page.wait_for_function(MEDIA + ".length === 2")
    ms = P(page, MEDIA)
    ok(all(len(m.get('sha', '')) == 64 and m['shaN'] == m['size'] for m in ms), '넣을 때 지문(SHA-256)과 크기를 적어 둬요', [(m.get('sha'), m.get('shaN'), m['size']) for m in ms])
    aId = next(m['id'] for m in ms if m['name'] == 'a.png')
    # 다시 넣으면 한 번 물어요 (건너뛰기가 기본, Enter)
    add([a2, c]); page.wait_for_selector('.dlg >> text=같은 그림이 있어요')
    txt = page.locator('.dlg').inner_text()
    ok('이미 보관함에 있는 그림 1장이 있어요' in txt and '나머지 1장은' in txt and "'a 다른 이름.png'" in txt and "'a.png'" in txt, '이름이 달라도 내용이 같으면 알려요', txt)
    ok(P(page, "document.activeElement.textContent") == '건너뛰기', '건너뛰기가 기본이에요')
    page.keyboard.press('Enter'); page.wait_for_function(MEDIA + ".length === 3"); page.wait_for_timeout(300)
    ok(sorted(m['name'] for m in P(page, MEDIA)) == ['a.png', 'b.png', 'c.png'], '같은 그림은 건너뛰고 나머지만 들어가요')
    ok(P(page, "[...__potato.picked]") == [aId], '보관함에 있던 그림을 골라 보여 줘요', P(page, "[...__potato.picked]"))
    ok('건너뛰었어요' in toasts(page), '건너뛰었다고 알려요', toasts(page))
    ok(P(page, "id => !!document.querySelector(`.bin-panel .media[data-id=\"${id}\"].dup-flash`)", aId), '보관함에서 잠깐 반짝여요')
    # 그래도 넣기
    add([a2]); page.wait_for_selector('.dlg >> text=같은 그림이 있어요'); page.click('.dlg-foot >> text=그래도 넣기'); page.wait_for_function(MEDIA + ".length === 4")
    ok(P(page, MEDIA + ".filter(m => m.name === 'a 다른 이름.png').length") == 1, '그래도 넣기를 고르면 넣어요')
    # Esc로 닫으면 건너뛰기
    add([a]); page.wait_for_selector('.dlg >> text=같은 그림이 있어요'); page.keyboard.press('Escape'); page.wait_for_timeout(500)
    ok(len(P(page, MEDIA)) == 4, '창을 닫으면 건너뛰어요')
    # 예전 그림(지문 없음)은 그때 세어 적어요. 크기가 바뀐 틀린 지문은 쓰지 않아요
    P(page, "id => __potato.store.patchMedia(id, { sha: undefined, shaN: undefined })", aId)
    bId = next(m['id'] for m in P(page, MEDIA) if m['name'] == 'b.png')
    P(page, "id => __potato.store.patchMedia(id, { sha: 'f'.repeat(64), shaN: 1 })", bId)
    add([a, b]); page.wait_for_selector('.dlg >> text=같은 그림이 있어요')
    ok('그림 2장이 있어요' in page.locator('.dlg').inner_text(), '지문이 없거나 틀린 예전 그림도 알아봐요', page.locator('.dlg').inner_text())
    page.click('.dlg-foot >> text=건너뛰기'); page.wait_for_timeout(400)
    mA, mB = [P(page, "id => __potato.state.project.media.find(m => m.id === id)", i) for i in (aId, bId)]
    ok(len(mA.get('sha', '')) == 64 and mA['shaN'] == mA['size'] and mB['sha'] != 'f' * 64 and mB['shaN'] == mB['size'], '센 지문을 적어 둬요 (다음엔 다시 안 세요)', mA.get('sha'), mB.get('sha'))
    ok(P(page, "id => __potato.store.history.items.at(-1).snap.media.find(m => m.id === id).sha", aId) == mA['sha'], '되돌리기 기록에도 함께 적어요')
    # 안 보이는 그림(붓질 등)과는 견주지 않고, 한 번에 넣는 것끼리는 묻지 않아요
    with open(d, 'rb') as fh: dbytes = list(fh.read())
    P(page, "async bytes => { await __potato.store.addMedia(new File([new Uint8Array(bytes)], 'd.png', { type: 'image/png' }), null, { hidden: true }); }", dbytes)
    n = len(P(page, MEDIA)); d2 = D / 'd 사본.png'; d2.write_bytes(Path(d).read_bytes())
    add([d, d2]); page.wait_for_function(MEDIA + ".length === %d" % (n + 2)); page.wait_for_timeout(200)
    ok(page.locator('.dlg').count() == 0, '안 보이는 그림이나 같이 넣는 것끼리는 묻지 않아요')
    # ZIP: 그 안의 같은 그림도
    z = D / '묶음.zip'
    with zipfile.ZipFile(z, 'w') as zf: zf.write(c, '묶음/c.png'); zf.write(e, '묶음/e.png')
    n = len(P(page, MEDIA)); add([z]); page.wait_for_selector('.dlg >> text=같은 그림이 있어요')
    ok("'c.png'" in page.locator('.dlg').inner_text(), 'ZIP 속 그림도 알아봐요'); page.click('.dlg-foot >> text=건너뛰기'); page.wait_for_function(MEDIA + ".length === %d" % (n + 1))
    ok(P(page, MEDIA + ".at(-1).name") == 'e.png', 'ZIP에서 새 그림만 들어가요')
    # 이미지 작업실에서 열 때: 묻지 않고 보관함의 그림으로 열어요. 알림의 '그래도 새로 넣기'
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(200)
    with open(a, 'rb') as fh: abytes = list(fh.read())
    n = len(P(page, MEDIA))
    P(page, "async bytes => { await __potato.image.importFiles([new File([new Uint8Array(bytes)], 'a.png', { type: 'image/png' })], { asNew: true }); }", abytes)
    page.wait_for_function("__potato.state.project.canvases.length === 1"); page.wait_for_timeout(200)
    ok(page.locator('.dlg').count() == 0 and len(P(page, MEDIA)) == n and P(page, AC + ".layers[0].mediaId") == aId, '열 때는 묻지 않고 보관함의 그림으로 열어요')
    page.wait_for_selector('.toast >> text=그래도 새로 넣기'); page.click('.toast >> text=그래도 새로 넣기'); page.wait_for_function(MEDIA + ".length === %d" % (n + 1))
    ok(P(page, HL)[-1] == '그림 1장 넣기', '그래도 새로 넣기로 따로 넣어요', P(page, HL)[-3:])
    # 내용만 같고 이름이 다르면 예전처럼 새로 넣어서 열어요 (탭 이름·저장할 파일 이름이 그 이름대로)
    n = len(P(page, MEDIA)); c0 = len(P(page, "__potato.state.project.canvases"))
    P(page, "async bytes => { await __potato.image.importFiles([new File([new Uint8Array(bytes)], '다른 이름.png', { type: 'image/png' })], { asNew: true }); }", abytes)
    page.wait_for_function("__potato.state.project.canvases.length === %d" % (c0 + 1)); page.wait_for_timeout(200)
    ok(len(P(page, MEDIA)) == n + 1 and P(page, MEDIA + ".at(-1).name") == '다른 이름.png' and P(page, AC + ".name") == '다른 이름' and P(page, AC + ".layers[0].mediaId") != aId and page.locator('.dlg').count() == 0,
       '이름이 다르면 열 때 새로 넣어요', P(page, AC + ".name"))
    # 컷 작업실에 놓을 때도 이름까지 같은 그림은 보관함의 것을 그대로 놓아요
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(200); P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(200)
    n = len(P(page, MEDIA)); PGE = "__potato.state.project.pages.find(p => p.id === __potato.state.project.activePage).els"
    P(page, "async bytes => { await __potato.cut.placeFiles([new File([new Uint8Array(bytes)], 'a.png', { type: 'image/png' })]); }", abytes); page.wait_for_timeout(200)
    ok(len(P(page, MEDIA)) == n and P(page, PGE + ".at(-1).mediaId") == aId and page.locator('.dlg').count() == 0, '컷에 놓을 때도 보관함의 그림을 그대로 놓아요', P(page, PGE + ".length"))
    # 수천 장 작업: 크기가 다른 그림은 읽지 않아서 금방 (예전 그림 3000장, 넣을 그림 300장)
    t = P(page, """async () => { const p = __potato.state.project, fake = []; for (let i = 0; i < 3000; i++) fake.push({ id: 'mfake' + i, name: 'x' + i, type: 'image', w: 1, h: 1, size: 5000000 + i, folder: null });
      const keep = p.media; p.media = keep.concat(fake); const fs = []; for (let i = 0; i < 300; i++) fs.push(new File([new Uint8Array(1000 + i)], 'n' + i + '.png', { type: 'image/png' }));
      const t0 = performance.now(), r = await __potato.dupes.findDupes(fs), ms = performance.now() - t0; p.media = keep; return [ms, r.size]; }""")
    print('    3000장 작업에 300장 견주기: %.0fms' % t[0])
    ok(t[1] == 0 and t[0] < 300, '수천 장 작업에서도 금방 끝나요', t)
    ok(not page.errs, '오류 없음', page.errs); br.close()


def r2dup(pw):
    spec = importlib.util.spec_from_file_location('r2mock', HERE / 'r2mock.py'); r2mock = importlib.util.module_from_spec(spec); spec.loader.exec_module(r2mock)
    m = r2mock.Mock(); bio = io.BytesIO(); Image.new('RGB', (64, 48), (90, 20, 160)).save(bio, 'PNG'); same = bio.getvalue()
    bio2 = io.BytesIO(); Image.new('RGB', (64, 48), (10, 160, 60)).save(bio2, 'PNG')
    m.put('EV/한장.png', same, 'image/png'); m.put('EV/sub/같은그림.png', same, 'image/png'); m.put('EV/다른.png', bio2.getvalue(), 'image/png')
    br, page = start(pw)
    pid = P(page, """async ([url, ak, sk]) => { const v = __potato.r2.vault, p = v.saveProfile({ name: '시험', account: 'acc', bucket: 'assets', endpoint: url, publicUrl: url + '/pub' }); await v.setSecret(p.id, ak, sk); v.setCurrent(p.id); return p.id; }""", [m.url, r2mock.AK, r2mock.SK])
    P(page, "async bytes => { await __potato.image.importFiles([new File([new Uint8Array(bytes)], '내 그림.png', { type: 'image/png' })], { lib: true }); }", list(same))
    page.wait_for_function("__potato.state.project.media.filter(m => !m.hidden).length === 1")
    P(page, """async pf => { const c = await __potato.r2.vault.clientOf(pf), all = await c.listAll('EV/'); window.__r2r = __potato.r2.ui.importObjects(pf, all, { client: c }); }""", pid)
    page.wait_for_selector('.dlg >> text=같은 그림이 있어요'); txt = page.locator('.dlg').inner_text()
    ok('그림 2장이 있어요' in txt and '나머지 1장은' in txt, 'R2에서 가져올 때도 보관함에 있는 그림을 알려요', txt)
    page.click('.dlg-foot >> text=건너뛰기'); r = P(page, "window.__r2r.then(r => ({ made: r.made.map(m => m.name), dup: r.dup }))")
    ok(r == {'made': ['다른.png'], 'dup': 2}, '같은 그림은 건너뛰고 다른 것만 가져와요', r)
    ok(not page.errs, '오류 없음', page.errs); br.close(); m.close()


with sync_playwright() as pw:
    for f in (sel17, dup18, r2dup):
        print(f.__name__, flush=True)
        try: f(pw)
        except Exception as ex: ok(False, f.__name__ + ' 멈춤', repr(ex))
if FAIL:
    print('틀림:', FAIL); sys.exit(1)
print('모두 통과')
