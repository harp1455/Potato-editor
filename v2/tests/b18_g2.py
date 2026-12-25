"""베타 17 검수: 같은 그림 알림·보관함 (python3 -I tests/b18_g2.py)
8. R2의 다른 폴더에서 가져온 같은 그림은 묻지 않고 그 폴더 자리로 가져와요. 따로 넣은 그림과 같을 때만 묻고, 처음 단추·닫기는 '이 폴더 자리로 가져오기'
21. 그림을 열 때 같은 그림 알림이 떠도 보관함 고른 것·찾기·왼쪽 판이 그대로예요
31. 내용이 같은 그림이 여러 장이면 이름까지 같은 것과 짝지어요. 한 번에 넣는 파일끼리 똑같으면 알려요:
    보관함의 것 때문에 창이 뜰 때는 그 창에서 함께 묻고, 함께 넣는 것끼리만 같으면 멈추지 않고 넣은 뒤 '하나만 남기기' 알림을 띄워요
52. 같은 파일을 다시 열면 새 탭 대신 열린 그림판으로 가요. 이름만 다른 같은 그림은 알림의 '보관함 것 쓰기'로 바꿔요
72. 같은 그림 반짝임은 한 번만 짧게 (0.4초 안), 테두리를 흐리게 나타냈다 지워요
97. 소리·영상 파일이 같으면 창 제목이 '같은 파일이 있어요', '소리 1개를 보관함에 넣었어요'"""
import importlib.util
import io
import os
import sys
import tempfile
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('samples', HERE / 'samples.py'); samples = importlib.util.module_from_spec(spec); spec.loader.exec_module(samples)
PAGE = 'file://' + str(HERE.parent.parent / 'dist' / 'v2' / 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)
FAIL = []
MEDIA = "__potato.state.project.media.filter(m => !m.hidden)"
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"


def ok(c, what, *more):
    print('  ok' if c else '  틀림', what, *([] if c else [str(m)[:600] for m in more]), flush=True)
    if not c: FAIL.append(what)


def png_bytes(w, hh, col):
    b = io.BytesIO(); Image.new('RGBA', (w, hh), (*col, 255)).save(b, 'PNG'); return b.getvalue()


def start(pw):
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(30000); page.errs = []
    page.on('pageerror', lambda e: page.errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    page.goto(PAGE); page.click('text="예"'); page.wait_for_function("window.__potato && __potato.store && __potato.image && __potato.dupes && __potato.picked && __potato.r2")
    return br, page


toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')")
clear_toasts = lambda page: P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())")
# 파일 넣기: [[이름, 바이트], ...] → importFiles (o = { asNew } / { lib })
IMPORT = """async ([list, o]) => { const fs = list.map(([n, b, t]) => new File([new Uint8Array(b)], n, { type: t || 'image/png' })); window.__imp = __potato.image.importFiles(fs, o); }"""
imp = lambda page, files, o: P(page, IMPORT, [[[n, list(b)] + ([t] if t else []) for n, b, *t in files], o])
wait_imp = lambda page: P(page, "window.__imp")


def main(pw):
    br, page = start(pw)
    A = png_bytes(60, 40, (220, 30, 30)); Bb = png_bytes(60, 40, (30, 200, 30)); C = png_bytes(70, 40, (30, 30, 220))
    # ---- 31. 이름까지 같은 것과 먼저 짝지어요 ----
    imp(page, [['가 복사본.png', A]], {'lib': True}); wait_imp(page)
    imp(page, [['가.png', A]], {'lib': True}); page.wait_for_selector('.dlg >> text=같은 그림이 있어요'); page.click('.dlg-foot >> text=그래도 넣기'); wait_imp(page)
    names = sorted(m['name'] for m in P(page, MEDIA))
    ok(names == ['가 복사본.png', '가.png'], '내용이 같은 두 장을 넣었어요', names)
    got = P(page, "async b => { const r = await __potato.dupes.findDupes([new File([new Uint8Array(b)], '가.png', { type: 'image/png' })]); return [...r.values()].map(m => m.name); }", list(A))
    ok(got == ['가.png'], '같은 내용이 여러 장이면 이름까지 같은 그림과 짝지어요 (검수 31번)', got)
    n0 = len(P(page, MEDIA)); imp(page, [['가.png', A]], {'asNew': True}); wait_imp(page); page.wait_for_timeout(300)
    gaId = next(m['id'] for m in P(page, MEDIA) if m['name'] == '가.png')
    ok(len(P(page, MEDIA)) == n0 and P(page, AC + ".layers[0].mediaId") == gaId, '열어도 세 번째 사본이 생기지 않고 이름이 같은 그림으로 열어요', len(P(page, MEDIA)))
    # ---- 52. 같은 파일을 다시 열면 열린 그림판으로 ----
    clear_toasts(page); c0 = len(P(page, "__potato.state.project.canvases"))
    imp(page, [['가.png', A]], {'asNew': True}); wait_imp(page); page.wait_for_timeout(300)
    ok(len(P(page, "__potato.state.project.canvases")) == c0 and P(page, AC + ".src") == gaId, '같은 파일을 다시 열면 탭이 또 생기지 않고 그 그림판으로 가요 (검수 52번)', len(P(page, "__potato.state.project.canvases")))
    ok('이미 열려 있어서' in toasts(page), '열린 그림판으로 갔다고 알려요', toasts(page))
    # 이름만 다른 같은 그림: 새로 넣되 알림의 '보관함 것 쓰기'로 바꿔요
    clear_toasts(page); n1 = len(P(page, MEDIA)); c1 = len(P(page, "__potato.state.project.canvases"))
    imp(page, [['나.png', Bb]], {'lib': True}); wait_imp(page); bId = P(page, MEDIA + ".find(m => m.name === '나.png').id"); n1 += 1
    imp(page, [['나 사본.png', Bb]], {'asNew': True}); wait_imp(page); page.wait_for_timeout(300)
    ok(page.locator('.dlg').count() == 0 and len(P(page, MEDIA)) == n1 + 1 and P(page, AC + ".name") == '나 사본', '이름이 다르면 묻지 않고 새로 넣어 열어요', P(page, AC + ".name"))
    page.wait_for_selector('.toast >> text=보관함 것 쓰기'); ok("'나 사본.png' = 보관함의 '나.png'" in toasts(page), '같은 그림이 보관함에 있다고 멈추지 않는 알림으로 알려요', toasts(page))
    page.click('.toast >> text=보관함 것 쓰기'); page.wait_for_timeout(300)
    ok(P(page, AC + ".layers[0].mediaId") == bId and P(page, AC + ".src") == bId and P(page, AC + ".name") == '나' and len(P(page, MEDIA)) == n1, "'보관함 것 쓰기'로 보관함의 그림으로 바꾸고 새로 넣은 것은 빼요", P(page, AC + ".name"), len(P(page, MEDIA)))
    ok(len(P(page, "__potato.state.project.canvases")) == c1 + 1, '그림판은 하나만 열려 있어요')
    # ---- 21. 열 때 같은 그림 알림: 고른 것·찾기·왼쪽 판 그대로 ----
    P(page, "__potato.settings.set('room', 'image')"); page.wait_for_timeout(200)
    D = png_bytes(50, 50, (240, 200, 20)); imp(page, [['라.png', D]], {'lib': True}); wait_imp(page)   # 보관함에 하나뿐인 그림 (이름도 같게 열어요)
    P(page, "id => { __potato.picked.clear(); __potato.picked.add(id); __potato.emit(); }", bId); page.wait_for_timeout(200)
    page.fill('.bin-find input', '나'); page.wait_for_timeout(400)
    tabs = P(page, "[...document.querySelectorAll('.zone-tab')].map(t => t.dataset.panel)")
    other = next((t for t in tabs if t not in ('media',) and P(page, "t => !!document.querySelector(`.zone-tab[data-panel=\"${t}\"]`)", t) and P(page, "t => { const b = document.querySelector(`.zone-tab[data-panel=\"${t}\"]`), m = document.querySelector('.zone-tab[data-panel=\"media\"]'); return !!(b && m && b.parentNode === m.parentNode); }", t)), None)
    if other: page.click(f'.zone-tab[data-panel="{other}"]'); page.wait_for_timeout(300)
    clear_toasts(page)
    imp(page, [['라.png', D]], {'asNew': True}); wait_imp(page); page.wait_for_timeout(600)
    ok('보관함의 것을 그대로 썼어요' in toasts(page), '같은 그림 알림이 떴어요', toasts(page))
    ok(P(page, "[...__potato.picked]") == [bId], '보관함에 골라 둔 그림이 그대로예요 (검수 21번)', P(page, "[...__potato.picked]"))
    ok(P(page, "document.querySelector('.bin-find input') ? document.querySelector('.bin-find input').value : '(안 보임)'") in ('나', '(안 보임)'), '찾기 글이 그대로예요')
    if other: ok(P(page, "t => document.querySelector(`.zone-tab[data-panel=\"${t}\"]`).classList.contains('on')", other), '왼쪽 판이 보관함으로 바뀌지 않아요', other)
    page.click('.zone-tab[data-panel="media"]') if P(page, "!!document.querySelector('.zone-tab[data-panel=\"media\"]')") else None
    page.wait_for_timeout(200); page.fill('.bin-find input', ''); page.wait_for_timeout(300)
    # ---- 72. 반짝임은 한 번만 짧게 ----
    an = P(page, """id => { const e = document.querySelector(`.bin-panel .media[data-id="${id}"]`); if (!e) return null; e.classList.remove('dup-flash'); void e.offsetWidth; e.classList.add('dup-flash');
      const s = getComputedStyle(e, '::after'), m = getComputedStyle(e); return { name: s.animationName, dur: s.animationDuration, n: s.animationIterationCount, own: m.animationName, op: s.opacity }; }""", bId)
    ok(an and an['name'] == 'pote-dup' and float(an['dur'].rstrip('s')) <= 0.4 and an['n'] == '1' and an['own'] == 'none', '같은 그림 반짝임은 한 번만 0.4초 안에, 테두리만 흐리게 (검수 72번)', an)
    kf = P(page, """(() => { for (const sh of document.styleSheets) { let rs; try { rs = sh.cssRules; } catch (_) { continue; } for (const r of rs) if (r.type === 7 && r.name === 'pote-dup') return r.cssText; } return ''; })()""")
    ok('opacity' in kf and 'box-shadow' not in kf, '반짝임은 흐리기만 바꿔요 (그림자 색을 움직이지 않아요)', kf)
    # ---- 31. 한 번에 넣는 것끼리 똑같으면 알려요 ----
    clear_toasts(page); n2 = len(P(page, MEDIA))
    imp(page, [['다.png', C], ['다 사본.png', C]], {'lib': True}); wait_imp(page); page.wait_for_timeout(300)
    ok(page.locator('.dlg').count() == 0 and len(P(page, MEDIA)) == n2 + 2, '함께 넣는 것끼리만 같으면 창으로 멈추지 않고 둘 다 넣어요', len(P(page, MEDIA)) - n2)
    t = toasts(page)
    ok("'다 사본.png' = '다.png'" in t and page.locator('.toast-act >> text=하나만 남기기').count() == 1, "함께 넣은 것끼리 똑같다고 알리고 '하나만 남기기'를 줘요 (검수 31번)", t)
    page.click('.toast-act >> text=하나만 남기기'); page.wait_for_timeout(300)
    ok([m['name'] for m in P(page, MEDIA)[n2:]] == ['다.png'] and '보관함에서 뺐어요' in toasts(page), "'하나만 남기기'를 누르면 뒤의 것을 빼요", [m['name'] for m in P(page, MEDIA)[n2:]], toasts(page))
    # 보관함의 것 때문에 창이 뜨면 함께 넣는 것끼리 같은 것도 그 창에서 같이 물어요
    E = png_bytes(50, 50, (120, 160, 20)); clear_toasts(page); n3 = len(P(page, MEDIA))
    imp(page, [['다 셋째.png', C], ['바.png', E], ['바 사본.png', E]], {'lib': True}); page.wait_for_selector('.dlg >> text=같은 그림이 있어요')
    txt = page.locator('.dlg').inner_text()
    ok("보관함의 '다.png'" in txt and "함께 넣는 '바.png'" in txt, '보관함의 것과 함께 넣는 것끼리 같은 것을 한 창에서 물어요 (검수 31번)', txt)
    page.keyboard.press('Enter'); wait_imp(page); page.wait_for_timeout(300)
    ok([m['name'] for m in P(page, MEDIA)[n3:]] == ['바.png'], '건너뛰면 같은 것은 넣지 않고 하나만 넣어요', [m['name'] for m in P(page, MEDIA)[n3:]])
    ok('2장은 건너뛰었어요' in toasts(page), '건너뛴 수를 알려요', toasts(page))
    # ---- 97. 소리 파일: 창 제목과 토씨 ----
    snd_dir = tempfile.mkdtemp(); mp3 = Path(snd_dir) / '시험소리.wav'; mp3.write_bytes(samples.sound_wav())
    if True:
        P(page, "__potato.settings.set('room', 'cut')"); page.wait_for_selector('[aria-label="그림 넣기"]'); clear_toasts(page)
        with page.expect_file_chooser() as fc: P(page, "document.querySelector('[aria-label=\"그림 넣기\"]').click()")
        fc.value.set_files([str(mp3)]); page.wait_for_function("__potato.state.project.media.some(m => m.type === 'audio')", timeout=30000); page.wait_for_timeout(500)
        ok('소리 1개를 보관함에 넣었어요' in toasts(page), "'소리 1개를'처럼 토씨가 맞아요 (검수 97번)", toasts(page))
        with page.expect_file_chooser() as fc: P(page, "document.querySelector('[aria-label=\"그림 넣기\"]').click()")
        fc.value.set_files([str(mp3)]); page.wait_for_selector('.dlg >> text=같은 파일이 있어요', timeout=30000)
        ok(page.locator('.dlg >> text=같은 그림이 있어요').count() == 0, "소리 파일이면 창 제목이 '같은 파일이 있어요'예요 (검수 97번)")
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
        # 겹친 것은 그림이고 함께 넣는 것이 소리이면 나머지는 '파일 N개'로 세요 (소리를 '장'으로 세지 않아요)
        import wave
        wb = io.BytesIO(); w = wave.open(wb, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(b'\x00\x10' * 8000); w.close()
        with page.expect_file_chooser() as fc: P(page, "document.querySelector('[aria-label=\"그림 넣기\"]').click()")
        fc.value.set_files([{'name': '다 넷째.png', 'mimeType': 'image/png', 'buffer': C}, {'name': '삑.wav', 'mimeType': 'audio/wav', 'buffer': wb.getvalue()}]); page.wait_for_selector('.dlg >> text=같은 그림이 있어요', timeout=30000)
        txt = page.locator('.dlg').inner_text()
        ok('나머지 파일 1개는 그대로 들어가요' in txt and '나머지 1장' not in txt, "나머지가 소리이면 '파일 1개'로 세요 (검수 97번)", txt)
        page.keyboard.press('Escape'); page.wait_for_timeout(500)
    else: print('  (시험 소리 파일이 없어서 97번 소리 시험은 건너뛰어요)')
    ok(not page.errs, '화면 오류가 없어요', page.errs); br.close()


def r2(pw):
    spec = importlib.util.spec_from_file_location('r2mock', HERE / 'r2mock.py'); r2mock = importlib.util.module_from_spec(spec); spec.loader.exec_module(r2mock)
    m = r2mock.Mock(); A = png_bytes(200, 150, (200, 30, 30)); B2 = png_bytes(200, 150, (30, 200, 30)); C = png_bytes(200, 150, (30, 30, 200)); E = png_bytes(64, 48, (90, 20, 160))
    m.put('DH1/01.png', A, 'image/png'); m.put('DH1/02.png', B2, 'image/png'); m.put('DH2/01.png', A, 'image/png'); m.put('DH2/02.png', C, 'image/png'); m.put('EV/한장.png', E, 'image/png')
    br, page = start(pw)
    try:
        pf = P(page, """async ([url, b, ak, sk]) => { const v = __potato.r2.vault, p = v.saveProfile({ name: '시험', account: 'acc', bucket: b, endpoint: url, publicUrl: url + '/pub' }); await v.setSecret(p.id, ak, sk); v.setCurrent(p.id); return p.id; }""", [m.url, r2mock.BUCKET, r2mock.AK, r2mock.SK])
        GO = """async ([pf, dir]) => { window.__R = null; (async () => { const c = await __potato.r2.vault.clientOf(pf), all = await c.listAll(dir); const r = await __potato.r2.ui.importObjects(pf, all, { client: c }); window.__R = { made: r.made.map(m => m.r2.k), dup: r.dup }; })(); }"""
        P(page, GO, [pf, 'DH1/']); page.wait_for_function("window.__R"); ok(len(P(page, "window.__R")['made']) == 2, 'DH1을 가져왔어요')
        P(page, GO, [pf, 'DH2/']); page.wait_for_function("window.__R || document.querySelector('.dlg')"); page.wait_for_timeout(300)
        ok(page.locator('.dlg').count() == 0, 'R2의 다른 폴더에서 가져온 같은 그림은 묻지 않아요 (검수 8번)', P(page, "(document.querySelector('.dlg') || {}).textContent"))
        if page.locator('.dlg').count(): page.keyboard.press('Escape')
        page.wait_for_function("window.__R"); r = P(page, "window.__R")
        ok(sorted(r['made']) == ['DH2/01.png', 'DH2/02.png'] and r['dup'] == 0, '새 번호 폴더의 같은 그림도 그 폴더 자리로 가져와요', r)
        keys = sorted(x['r2']['k'] for x in P(page, MEDIA) if x.get('r2'))
        ok(keys == ['DH1/01.png', 'DH1/02.png', 'DH2/01.png', 'DH2/02.png'], '보관함에 R2 폴더 모양 그대로 들어가요', keys)
        # 따로 넣은 그림과 같으면 물어요: 처음 단추는 '이 폴더 자리로 가져오기', 닫아도 가져와요
        P(page, "async b => { await __potato.image.importFiles([new File([new Uint8Array(b)], '내 그림.png', { type: 'image/png' })], { lib: true }); }", list(E))
        P(page, GO, [pf, 'EV/']); page.wait_for_selector('.dlg >> text=같은 그림이 있어요'); txt = page.locator('.dlg').inner_text()
        ok(P(page, "document.activeElement.textContent") == '이 폴더 자리로 가져오기', "처음 단추는 '이 폴더 자리로 가져오기'예요", P(page, "document.activeElement.textContent"))
        ok('아직 안 가져옴' in txt and '배포' in txt, '건너뛰면 배포에서 빠진다고 알려요', txt)
        page.keyboard.press('Escape'); page.wait_for_function("window.__R"); r = P(page, "window.__R")
        ok(r['made'] == ['EV/한장.png'], '창을 닫아도 가져와요', r)
        # (검수 4번 둘레) 일괄 처리 → R2 배포: 움직이는 그림은 '움직이는 그림이라 손대지 않았어요'라는 까닭으로 보류돼요
        fr = [Image.new('RGB', (120, 90), c) for c in ((200, 30, 30), (30, 30, 200))]; ab = io.BytesIO(); fr[0].save(ab, 'WEBP', save_all=True, append_images=fr[1:], duration=200, loop=0)
        m.put('AN/01.png', png_bytes(120, 90, (10, 120, 200)), 'image/png'); m.put('AN/02.webp', ab.getvalue(), 'image/webp')
        P(page, GO, [pf, 'AN/']); page.wait_for_function("window.__R"); ok(len(P(page, "window.__R")['made']) == 2, 'AN을 가져왔어요')
        P(page, "__potato.settings.set('room', 'batch')"); page.wait_for_selector('.batch-row')
        fid = P(page, "__potato.state.project.folders.find(f => f.name === 'AN' && !f.parent).id")
        P(page, "f => __potato.settings.set('batch', { ...(__potato.settings.get('batch') || {}), from: f, out: 'r2', cz: false, follow: false, wm: { on: true, kind: 'text', text: 'WM' } })", fid)
        page.wait_for_function("document.querySelector('select[data-k=out]')?.value === 'r2'"); P(page, "__potato.run('batch.run')")
        page.wait_for_selector('.r2-dep', timeout=60000); page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows')
        hold = P(page, "[...document.querySelectorAll('.r2-rowi[data-state=hold]')].map(e => [e.getAttribute('data-key'), e.getAttribute('title')])")
        ok(len(hold) == 1 and hold[0][0].endswith('02.webp') and '움직이는 그림' in (hold[0][1] or ''), "R2 배포에서 움직이는 그림은 까닭('움직이는 그림이라 손대지 않았어요')과 함께 보류돼요", hold)
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
    finally:
        ok(not page.errs, '화면 오류가 없어요', page.errs); br.close(); m.close()


with sync_playwright() as pw:
    for f in (main, r2):
        print(f.__name__, flush=True)
        try: f(pw)
        except Exception as ex: ok(False, f.__name__ + ' 멈춤', repr(ex))
if FAIL:
    print('틀림:', FAIL); sys.exit(1)
print('모두 통과')
