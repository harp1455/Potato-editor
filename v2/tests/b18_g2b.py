"""베타 17 검수: 흰칠 붓·일괄 처리·컷 놓기 (python3 -I tests/b18_g2b.py)
1. 그림판에서 흰칠한 그림을 컷에 놓거나 일괄 처리하면 가린 그대로 나가요 (컷은 한 번 묻고, 일괄 처리는 '그림판에서 고친 대로'가 처음 값). 보관함 썸네일에 '그림판에서 고침'
   따라 하기로 다른 그림판을 따라 해도 흰칠한 그대로 나가요(빈 그림이 아니에요). 영상 장면으로 넣을 때도 물어요. '원래 그림으로'는 이번 한 번만
3. 가리기 붓 처음 값(부드럽게 20%)이어도 붓 동그라미 안쪽은 다 가려요 (부드러운 곳은 바깥에만)
4. 움직이는 WebP는 일괄 처리(워터마크 등)에서 손대지 않고 알려요. 손볼 것이 없으면 움직이는 그대로 나가요
46. WebP로 만들 수 없는 긴 그림은 원래 형식으로 저장하고, 못 한 그림은 끝 알림에 이름과 까닭이 나와요
47. 보정·워터마크 미리 보기는 앞·뒤 단추로 그림을 고르고, 아주 긴 그림은 워터마크 쪽만 잘라 크게 보여요
60. 일괄 처리 작업실의 위 단추 글자는 '일괄 처리 시작'
64. 일괄 처리 보정에 '선명하게' 막대
93. 필터 파일 오류 알림에 'WebGL2'·'1D'·'3D LUT' 같은 말이 없어요"""
import importlib.util
import io
import sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
PAGE = 'file://' + str(HERE.parent.parent / 'dist' / 'v2' / 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []
MEDIA = "__potato.state.project.media.filter(m => !m.hidden)"
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"
spec = importlib.util.spec_from_file_location('samples', HERE / 'samples.py'); samples = importlib.util.module_from_spec(spec); spec.loader.exec_module(samples)
LONG_NAME, LONG_BYTES = samples.LONG_NAME, samples.long_png()


def ok(c, what, *more):
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:600] for m in more]), flush=True)
    if not c: FAIL.append(what)


def start(pw):
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1); page = ctx.new_page(); page.set_default_timeout(30000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.batch && __potato.fit && __potato.picked && __potato.cut")
    P(page, "window.showDirectoryPicker = undefined")
    return br, page


toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')")
clear_toasts = lambda page: P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
SETB = "p => __potato.settings.set('batch', { ...(__potato.settings.get('batch') || {}), ...p })"
# 한 색 그림 만들어 넣기: [[이름, 폭, 높이, 색]] → { 이름: id }. asNew면 그림판으로도 열어요
MAKE = """async ([specs, o]) => { const files = [];
  for (const [n, w, hh, col] of specs) { const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, w, hh); files.push(new File([await new Promise(r => c.toBlob(r, 'image/png'))], n, { type: 'image/png' })); }
  const before = __potato.state.project.media.length; await __potato.image.importFiles(files, o);
  return Object.fromEntries(__potato.state.project.media.slice(before).filter(m => !m.hidden).map(m => [m.name, m.id])); }"""
ADD = """async ([n, b, t]) => { const before = __potato.state.project.media.length; await __potato.image.importFiles([new File([new Uint8Array(b)], n, { type: t })], { lib: true }); const m = __potato.state.project.media.slice(before).find(m => !m.hidden); return m && m.id; }"""
# 보관함 그림 한 점의 색: [id, x, y]
PIX = """async ([id, x, y]) => { const b = await __potato.store.mediaBlob(id), bmp = await createImageBitmap(b), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0); return [...g.getImageData(x, y, 1, 1).data]; }"""
pink = lambda px: px[0] > 230 and px[1] < 60 and px[2] > 100
white = lambda px: min(px[:3]) >= 248


def run_bin(page, ids, n=1, extra=None):   # 고른 그림을 일괄 처리해서 보관함 새 폴더로. 새로 생긴 보관함 그림 [id, 이름]
    P(page, "ids => { __potato.picked.clear(); ids.forEach(i => __potato.picked.add(i)); __potato.emit(); }", ids)
    P(page, SETB, {'from': 'picked', 'out': 'bin', **(extra or {})}); m0 = P(page, "__potato.state.project.media.length"); clear_toasts(page)
    P(page, "__potato.run('batch.run')")
    page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => /넣었어요|하지 못했어요|처리하지 못했어요/.test(e.textContent))", timeout=90000); page.wait_for_timeout(200)
    return P(page, "n => __potato.state.project.media.slice(n).filter(m => !m.hidden).map(m => [m.id, m.name])", m0)


def main(pw):
    br, page = start(pw)
    I = P(page, MAKE, [[['분홍.png', 400, 300, 'rgb(255,0,128)']], {'asNew': True}]); pid = I['분홍.png']; page.wait_for_timeout(600)
    # ---- 3. 가리기 붓 처음 값으로 가로 한 줄 ----
    page.keyboard.press('k'); page.wait_for_timeout(300)
    if page.locator('text=알겠어요').count(): page.click('text=알겠어요')
    o = P(page, "(() => { const o = Object.assign({ cover: 'white', cshape: 'brush', csize: 40, csoft: 20 }, __potato.settings.get('paint') || {}); const v = __potato.image.view; return { tool: v.tool, cover: o.cover, cshape: o.cshape, csize: o.csize, csoft: o.csoft, zoom: v.zoom, ox: v.ox, oy: v.oy }; })()")
    ok(o['tool'] == 'cover' and o['cover'] == 'white' and o['csize'] == 40 and o['csoft'] == 20, '가리기 붓 처음 값 (흰칠, 굵기 40, 부드럽게 20%)', o)
    r = P(page, "(() => { const cv = __potato.image.viewWrap().querySelector('canvas'); const b = cv.getBoundingClientRect(); return [b.left, b.top]; })()")
    S = lambda x, y: (r[0] + o['ox'] + x * o['zoom'], r[1] + o['oy'] + y * o['zoom'])
    page.mouse.move(*S(40, 150)); page.mouse.down(); page.mouse.move(*S(360, 150), steps=16); page.mouse.up(); page.wait_for_timeout(1200)
    col = P(page, """async () => { const c = __potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas); const f = await __potato.image.flatten(c), d = f.getContext('2d').getImageData(0, 0, f.width, f.height).data;
      const out = {}; for (let y = 120; y <= 180; y++) { const k = (y * f.width + 200) * 4; out[y] = [d[k], d[k + 1], d[k + 2]]; } return out; }""")
    inside = [y for y in range(131, 170) if not white(col[str(y)])]
    ok(not inside, '붓 동그라미 안쪽(반지름 20)은 끝까지 다 가려요 (검수 3번)', {y: col[str(y)] for y in inside[:6]})
    ok(not white(col['180']) and col['176'] != [255, 0, 128], '부드러운 가장자리는 동그라미 바깥에 생겨요', col['176'], col['180'])
    # ---- 1. 보관함 썸네일 표시 ----
    page.wait_for_timeout(300)
    ok(P(page, "id => !!document.querySelector(`.bin-panel .media[data-id=\"${id}\"] .media-tag.edited`)", pid), "보관함 썸네일에 '그림판에서 고침'이 붙어요 (검수 1번)")
    # ---- 1. 컷에 놓기: 한 번 묻고, 고친 대로 ----
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(300); P(page, "__potato.run('cut.newPage')"); page.wait_for_timeout(300)
    PG = "__potato.state.project.pages.find(p => p.id === __potato.state.project.activePage).els"
    P(page, "id => { window.__pl = __potato.cut.placeInCut([id]); }", pid); page.wait_for_selector('.dlg >> text=그림판에서 고친 그림이 있어요')
    ok(P(page, "document.activeElement.textContent") == '그림판에서 고친 대로', "처음 단추는 '그림판에서 고친 대로'예요", P(page, "document.activeElement.textContent"))
    page.keyboard.press('Enter'); P(page, "window.__pl"); page.wait_for_timeout(300)
    e = P(page, PG + ".filter(e => e.type === 'panel').at(-1)")
    ok(e and e['mediaId'] != pid and white(P(page, PIX, [e['mediaId'], 200, 150])) and pink(P(page, PIX, [e['mediaId'], 20, 20])), '컷에는 흰칠한 그대로 들어가요 (가리기 전 원본이 아니에요)', e and e['mediaId'])
    ed1 = e['mediaId']; n_el = len(P(page, PG))
    P(page, "id => { window.__pl = __potato.cut.placeInCut([id]); }", pid); page.wait_for_selector('.dlg >> text=그림판에서 고친 그림이 있어요'); page.click('.dlg-foot >> text=원래 그림으로'); P(page, "window.__pl"); page.wait_for_timeout(200)
    ok(P(page, PG + ".filter(e => e.type === 'panel').at(-1).mediaId") == pid, "'원래 그림으로'를 고르면 보관함 원본을 놓아요")
    n_el = len(P(page, PG))
    P(page, "id => { window.__pl = __potato.cut.placeInCut([id]); }", pid); page.wait_for_selector('.dlg >> text=그림판에서 고친 그림이 있어요'); page.keyboard.press('Escape'); P(page, "window.__pl"); page.wait_for_timeout(200)
    ok(len(P(page, PG)) == n_el, '창을 닫으면 놓지 않아요')
    # 끌어다 놓기도 같아요 (같은 모양이면 만든 그림을 다시 써요)
    before = P(page, PG + ".filter(e => e.type === 'panel').map(e => [e.id, e.mediaId])")
    P(page, """id => { const w = document.querySelector('.viewport-wrap'), r = w.getBoundingClientRect(), dt = new DataTransfer(); dt.setData('application/x-potato-media', id); dt.setData('application/x-potato-medias', JSON.stringify([id]));
      w.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width / 2, clientY: r.top + 40 })); }""", pid)
    page.wait_for_selector('.dlg >> text=그림판에서 고친 그림이 있어요'); page.keyboard.press('Enter'); page.wait_for_timeout(500)
    now = P(page, PG + ".filter(e => e.type === 'panel').map(e => [e.id, e.mediaId])"); ch = [x for x in now if x not in before]
    ok(len(ch) == 1 and ch[0][1] == ed1, '끌어다 놓아도 고친 대로 놓고, 같은 모양이면 같은 그림을 다시 써요', before, now, ed1)
    # 반례: 뒤집기만 한 그림판은 가린 것이 없어서 묻지 않고 원래 그림을 놓아요
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(300)
    J = P(page, MAKE, [[['파랑.png', 200, 150, 'rgb(0,60,220)']], {'asNew': True}]); bid = J['파랑.png']; page.wait_for_timeout(400)
    P(page, "(() => { const c = " + AC + "; c.layers[0].flipX = true; __potato.store.commit('시험: 뒤집기'); })()")
    P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_timeout(300)
    P(page, "id => { window.__pl = __potato.cut.placeInCut([id]); }", bid); P(page, "window.__pl"); page.wait_for_timeout(300)
    ok(page.locator('.dlg >> text=그림판에서 고친 그림이 있어요').count() == 0 and bid in P(page, "JSON.stringify(" + PG + ")"), '뒤집기만 한 그림판은 묻지 않고 원래 그림을 놓아요', page.locator('.dlg').count())
    ok(not P(page, "id => !!document.querySelector(`.bin-panel .media[data-id=\"${id}\"] .media-tag.edited`)", bid), "뒤집기만 한 그림에는 '그림판에서 고침'이 붙지 않아요")
    # ---- 1. 일괄 처리: 고친 대로가 처음 값 ----
    P(page, "__potato.settings.set('room', 'batch')"); page.wait_for_selector('.batch-row')
    ok(page.locator('.top-chip.primary').inner_text().strip() == '일괄 처리 시작', "일괄 처리 작업실 위 단추 글자는 '일괄 처리 시작' (검수 60번)", page.locator('.top-chip.primary').inner_text())
    out = run_bin(page, [pid], extra={'wm': {'on': True, 'kind': 'text', 'text': 'WM', 'pos': 'tl', 'op': 100}})
    ok(len(out) == 1 and white(P(page, PIX, [out[0][0], 200, 150])), '워터마크 일괄 처리도 흰칠한 그대로 나가요 (검수 1번)', out)
    ok('그림판에서 고친 1장은 고친 대로' in toasts(page), '고친 대로 했다고 알려요', toasts(page))
    ok(page.locator('select[data-k="edits"]').count() == 1, "일괄 처리 화면에 '그림판에서 고친 그림' 칸이 나와요")
    out = run_bin(page, [pid], extra={'wm': {'on': False}})
    ok(len(out) == 1 and white(P(page, PIX, [out[0][0], 200, 150])), '아무것도 안 켜도(원본 그대로 길) 흰칠한 그대로 나가요', out)
    out = run_bin(page, [pid], extra={'edits': 'orig'})
    ok(len(out) == 1 and pink(P(page, PIX, [out[0][0], 200, 150])), "'보관함의 원래 그림으로'를 고르면 원본으로 해요", out)
    ok(P(page, "__potato.settings.get('batch').edits") == 'canvas' and "다음 일괄 처리는 다시 '그림판에서 고친 대로'" in toasts(page),
       "'보관함의 원래 그림으로'는 이번 한 번만이고, 다음 일괄 처리는 다시 고친 대로예요", P(page, "__potato.settings.get('batch').edits"), toasts(page))
    P(page, SETB, {'edits': 'canvas'})
    # 보관함 썸네일: 고친 그림도 '사용 중' 표시가 함께 붙어요 (그림판·컷에서 쓰는 그림이에요)
    ok(P(page, "id => !!document.querySelector(`.bin-panel .media[data-id=\"${id}\"] .media-tag.used`) && !!document.querySelector(`.bin-panel .media[data-id=\"${id}\"] .media-tag.edited`)", pid),
       "고친 그림 썸네일에 '사용 중'과 '그림판에서 고침'이 함께 붙어요")
    # 따라 하기 + 다른 그림판 + 흰칠한 대상: 흰칠한 그대로에 따라 할 그림판의 밝기가 들어가요 (빈 그림이 아니에요)
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(300)
    P(page, MAKE, [[['따라할.png', 400, 300, 'rgb(40,160,60)']], {'asNew': True}]); page.wait_for_timeout(400)
    P(page, "(() => { const c = " + AC + "; c.layers[0].adj = { bright: 30 }; __potato.store.commit('시험: 밝기'); })()")
    P(page, "__potato.settings.set('room', 'batch')"); page.wait_for_selector('.batch-row')
    P(page, "ids => { __potato.picked.clear(); ids.forEach(i => __potato.picked.add(i)); __potato.emit(); }", [pid])
    P(page, SETB, {'from': 'picked', 'follow': True, 'src': 'live', 'wm': {'on': True, 'kind': 'text', 'text': 'WM', 'pos': 'tl', 'op': 100}}); page.wait_for_selector('[data-k="fxPreview"]')
    page.wait_for_function("(() => { const s = __potato.fit.fx.previewState(); return !s.busy && s.text.includes('입혀 본'); })()"); page.wait_for_timeout(300)
    pv = P(page, "(() => { const c = document.querySelector('[data-k=fxPreview]'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 200) n++; return [n, c.width * c.height]; })()")
    ok(pv[0] > pv[1] * 0.9, '따라 하기 미리 보기에 흰칠한 그림이 보여요 (빈 바둑판이 아니에요)', pv)
    out = run_bin(page, [pid], extra={'follow': True, 'src': 'live', 'wm': {'on': True, 'kind': 'text', 'text': 'WM', 'pos': 'tl', 'op': 100}})
    c1, c2 = (P(page, PIX, [out[0][0], 200, 150]), P(page, PIX, [out[0][0], 380, 280])) if out else ([0] * 4, [0] * 4)
    ok(len(out) == 1 and white(c1) and c2[3] == 255 and pink(c2) and c2[2] > 140, '따라 하기 + 다른 그림판이어도 흰칠한 그대로에 밝기가 들어가요 (빈 그림이 아니에요)', out, c1, c2, toasts(page))
    P(page, SETB, {'follow': False, 'wm': {'on': False}})
    # 영상 작업실에 장면으로 넣을 때도 한 번 물어요 (컷과 같아요)
    P(page, "__potato.settings.set('room', 'video')"); page.wait_for_timeout(300)
    SC = "(__potato.state.project.sequences || []).flatMap(s => s.scenes || [])"
    P(page, "id => { window.__pv = __potato.video.placeFromBin([id]); }", pid); page.wait_for_selector('.dlg >> text=그림판에서 고친 그림이 있어요')
    ok(P(page, "document.activeElement.textContent") == '그림판에서 고친 대로', "영상에 넣을 때도 처음 단추는 '그림판에서 고친 대로'예요")
    page.keyboard.press('Enter'); P(page, "window.__pv"); page.wait_for_timeout(300)
    sc = P(page, SC + ".at(-1)")
    ok(sc and sc['mediaId'] != pid and white(P(page, PIX, [sc['mediaId'], 200, 150])), '영상 장면에도 흰칠한 그대로 들어가요 (검수 1번)', sc and sc.get('mediaId'))
    P(page, "id => { window.__pv = __potato.video.placeFromBin([id]); }", pid); page.wait_for_selector('.dlg >> text=그림판에서 고친 그림이 있어요'); page.click('.dlg-foot >> text=원래 그림으로'); P(page, "window.__pv"); page.wait_for_timeout(300)
    ok(P(page, SC + ".at(-1).mediaId") == pid, "영상에서도 '원래 그림으로'를 고르면 보관함 원본을 넣어요")
    n_sc = len(P(page, SC))
    P(page, "id => { window.__pv = __potato.video.placeFromBin([id]); }", pid); page.wait_for_selector('.dlg >> text=그림판에서 고친 그림이 있어요'); page.keyboard.press('Escape'); P(page, "window.__pv"); page.wait_for_timeout(200)
    ok(len(P(page, SC)) == n_sc, '영상에서도 창을 닫으면 넣지 않아요')
    P(page, "__potato.settings.set('room', 'batch')"); page.wait_for_selector('.batch-row')
    # ---- 64. 선명하게 막대 ----
    P(page, SETB, {'adj': {'on': True}}); page.wait_for_selector('input[data-k="adj.sharp"]')
    page.locator('input[data-k="adj.sharp"]').fill('50'); page.locator('input[data-k="adj.sharp"]').dispatch_event('change'); page.wait_for_timeout(150)
    av = P(page, "__potato.fit.fx.adjValue(__potato.settings.get('batch'))")
    ok(av and av.get('sharp') == 50, "일괄 처리 보정에 '선명하게'가 있어요 (검수 64번)", av)
    # ---- 93. 필터 파일 오류 말 ----
    msgs = []
    for name, text in (('일차.cube', 'LUT_1D_SIZE 2\n0 0 0\n1 1 1\n'), ('망가짐.cube', 'hello')):
        clear_toasts(page)
        with page.expect_file_chooser() as fc: page.select_option('select[data-k="adj.lut"]', '+file')
        fc.value.set_files(files=[{'name': name, 'mimeType': 'text/plain', 'buffer': text.encode()}]); page.wait_for_selector('.toast.err'); msgs.append(toasts(page))
    ok(not any(w in m for m in msgs for w in ('1D', '3D', 'LUT', 'WebGL')) and '쓸 수 없는 종류' in msgs[0] and '읽지 못했어요' in msgs[1], "필터 파일 오류에 어려운 말이 없어요 (검수 93번)", msgs)
    P(page, SETB, {'adj': {'on': False}})
    ok(not page.errs, '화면 오류가 없어요', page.errs); br.close()


def anim_long(pw):
    br, page = start(pw)
    # ---- 4. 움직이는 WebP ----
    fr = [Image.new('RGB', (120, 90), c) for c in ((200, 30, 30), (30, 30, 200))]; b = io.BytesIO(); fr[0].save(b, 'WEBP', save_all=True, append_images=fr[1:], duration=200, loop=0)
    aid = P(page, ADD, ['움짤.webp', list(b.getvalue()), 'image/webp']); P(page, "__potato.settings.set('room', 'batch')"); page.wait_for_selector('.batch-row')
    out = run_bin(page, [aid], extra={'wm': {'on': True, 'kind': 'text', 'text': 'WM'}, 'fmt': 'same'})
    ok(not out and '움직이는 그림 1장' in toasts(page) and '첫 장만' in toasts(page), '움직이는 WebP는 워터마크 일괄 처리에서 손대지 않고 알려요 (검수 4번)', out, toasts(page))
    out = run_bin(page, [aid], extra={'wm': {'on': False}, 'meta': 'keep'})
    raw = P(page, "async id => { const b = await __potato.store.mediaBlob(id), u = new Uint8Array(await b.arrayBuffer()); return String.fromCharCode(...u.subarray(0, Math.min(u.length, 4096))); }", out[0][0]) if out else ''
    ok(len(out) == 1 and 'ANMF' in raw, '손볼 것이 없으면 움직이는 그대로 나가요', out)
    # ---- 46. 긴 그림은 WebP 대신 원래 형식으로 ----
    lid = P(page, ADD, [LONG_NAME, list(LONG_BYTES), 'image/png'])
    sid = P(page, MAKE, [[['작은.png', 300, 200, 'rgb(90,140,200)']], {'lib': True}])['작은.png']
    out = run_bin(page, [lid, sid], extra={'fmt': 'image/webp', 'wm': {'on': False}, 'meta': 'strip'})
    names = set(n for _, n in out)
    ok(names == {'작은.webp', '웹툰_긴그림_800x18000.png'}, 'WebP로 못 만드는 긴 그림은 원래 형식(PNG)으로 저장해요 (검수 46번)', names)
    ok('원래 형식으로 저장했어요' in toasts(page) and LONG_NAME in toasts(page), '어느 그림을 원래 형식으로 했는지 알려요', toasts(page))
    out = run_bin(page, [lid, sid], extra={'fmt': 'same', 'cap': {'on': True, 'mb': 0.05, 'png': 'webp'}})
    t = toasts(page)
    ok("1장은 하지 못했어요: '웹툰_긴그림_800x18000.png'(" in t and '너무 길어서' in t, '못 한 그림은 끝 알림에 이름과 까닭이 나와요', t)
    ok("(너무 길어서 WebP로 바꿀 수 없어요)" in t and "'PNG가 넘을 때'" in t, '까닭 속 괄호가 겹치지 않고, 아주 긴 그림이면 고르는 법도 알려요 (검수 46번)', t)
    P(page, SETB, {'cap': {'on': False}, 'fmt': 'same'})
    # ---- 47. 미리 보기: 긴 그림은 잘라 크게, 앞·뒤 단추 ----
    P(page, "ids => { __potato.picked.clear(); ids.forEach(i => __potato.picked.add(i)); __potato.emit(); }", [lid, sid])
    P(page, SETB, {'from': 'picked', 'wm': {'on': True, 'kind': 'text', 'text': '@포테스튜디오', 'pos': 'br'}}); page.wait_for_selector('[data-k="fxPreview"]')
    page.wait_for_function("(() => { const s = __potato.fit.fx.previewState(); return !s.busy && s.text.includes('입혀 본'); })()"); page.wait_for_timeout(300)
    st = P(page, "__potato.fit.fx.previewState()")
    ok(st['w'] >= 300 and '잘라' in st['text'] and LONG_NAME in st['text'], '아주 긴 그림은 워터마크 쪽만 잘라 크게 보여요 (검수 47번)', st)
    br_px = P(page, "(() => { const c = document.querySelector('[data-k=fxPreview]'), g = c.getContext('2d'), d = g.getImageData(Math.round(c.width * 0.6), Math.round(c.height * 0.8), Math.round(c.width * 0.38), Math.round(c.height * 0.18)).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240) n++; return n; })()")
    ok(br_px > 20, '잘라 본 조각에 워터마크가 보여요', br_px)
    page.click('[data-k="fxPvNext"]'); page.wait_for_function("(() => { const s = __potato.fit.fx.previewState(); return !s.busy && s.text.includes('작은.png'); })()")
    ok('잘라' not in P(page, "__potato.fit.fx.previewState().text"), '다음 그림 단추로 다른 그림을 미리 봐요')
    ok(not page.errs, '화면 오류가 없어요', page.errs); br.close()


with sync_playwright() as pw:
    for f in (main, anim_long):
        print(f.__name__, flush=True)
        try: f(pw)
        except Exception as ex: ok(False, f.__name__ + ' 멈춤', repr(ex))
if FAIL:
    print('틀림:', FAIL); sys.exit(1)
print('모두 통과')
