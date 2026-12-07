# Training Studio 정답 고치기 창 시험 (팩 없이, 흉내 낸 AI로)
#   캐릭터 작업실 '정답 고치기' → 창 열기 → 붓·지우개로 사람 마스크 고침(한 화소는 한 사람) → 되돌리기·다시 하기 → 눌러서 고르기(흉내 SAM)
#   → 부위 칠하기(사람 안으로만) → 관절 끌기 → V로 가려짐·짐작 → X로 좌우 바꾸기(짝 표) → G 다 봤어요 → Ctrl+Enter 확정 → 닫고 다시 열기
#   → 확정 뒤 고치면 검수중 → 앞뒤 → 제외(까닭 필수) → 두 번째 샘플과 PageUp/PageDown, 한글 자판 단축키, 사용법·명령 찾기
#   python3 -I tests/tstudio.py
import os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tsfake import png_bytes, figure, start
from playwright.sync_api import sync_playwright

P = lambda page, js, arg=None: page.evaluate(js, arg) if arg is not None else page.evaluate(js)
D = tempfile.mkdtemp(); A = os.path.join(D, '사람.png'); B = os.path.join(D, '사람둘.png')
open(A, 'wb').write(png_bytes(320, 400, figure, True)); open(B, 'wb').write(png_bytes(320, 400, lambda x, y: figure(x, y, 30)))
DBG = "window.__tsDbg"
S = lambda page, js: P(page, "(() => { const D = window.__tsDbg, S = D.S, E = D.E0(); return (%s); })()" % js)
EV = "(o) => document.querySelector('.ts-stage').dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }))"
def ime(page, key, code, **mods):   # 한글 자판처럼: key는 자모, code는 글쇠 자리
    o = {'key': key, 'code': code}; o.update(mods); P(page, EV, o); page.wait_for_timeout(60)
def scr(page, x, y): r = P(page, "([x, y]) => window.__tsDbg.toScr(x, y)", [x, y]); return r['x'], r['y']
def stroke(page, pts, alt=False):
    if alt: page.keyboard.down('Alt')
    page.mouse.move(*scr(page, *pts[0])); page.mouse.down()
    for p in pts[1:]: page.mouse.move(*scr(page, *p), steps=6)
    page.mouse.up()
    if alt: page.keyboard.up('Alt')
    page.wait_for_timeout(80)
VIS = lambda page, x, y, k=None: S(page, "S.P[%s].vis[%d]" % ('S.sel' if k is None else k, y * 320 + x))
LAB = lambda page, x, y: S(page, "E.lab[%d]" % (y * 320 + x))
def saved(page): P(page, "window.__tsDbg.save()"); page.wait_for_timeout(50)
STORED = lambda page: P(page, "async () => __potato.ts.data.get(window.__tsDbg.S.s.id)")
def wait_toast(page, text, ms=8000): page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)

with sync_playwright() as pw:
    br, page, errs = start(pw, [A, B])
    # ---- 1) 캐릭터 작업실 → 정답 고치기 ----
    P(page, "__potato.state.project.activeCanvas = __potato.state.project.canvases[0].id; __potato.emit()")
    page.keyboard.press('Alt+4'); page.wait_for_selector('.char-room >> text=AI 정답 고치기 (학습 데이터)')
    page.click('.char-item >> text=정답 고치기'); page.wait_for_selector('.ts-dlg', timeout=20000); page.wait_for_function(DBG + " && window.__tsDbg.S.s")
    wait_toast(page, 'AI가 처음 낸 값을 저장했어요')
    assert P(page, "async () => (await __potato.ts.data.list()).length") == 1
    assert S(page, "[S.tab, S.view, S.P.length, S.s.review.status, E.p.gt]") == ['person', 'gt', 1, 'unreviewed', None]
    assert VIS(page, 160, 180) == 1 and VIS(page, 40, 40) == 0

    # ---- 2) 사람 마스크: 붓 → 지우개(Alt) → 되돌리기·다시 하기 ----
    stroke(page, [(30, 30), (60, 40)])
    assert VIS(page, 45, 35) == 1 and S(page, "S.s.review.status") == 'in_review' and S(page, "!!E.p.gt")
    stroke(page, [(30, 30), (60, 40)], alt=True); assert VIS(page, 45, 35) == 0
    page.keyboard.press('Control+z'); page.wait_for_timeout(80); assert VIS(page, 45, 35) == 1
    page.keyboard.press('Control+z'); page.wait_for_timeout(80); assert VIS(page, 45, 35) == 0 and S(page, "E.p.gt") is None   # 처음으로 (정답 없음)
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(80); assert VIS(page, 45, 35) == 1
    # 한글 자판: ㄷ(E) = 지우개, ㅠ(B) = 붓, ] = 크게
    ime(page, 'ㄷ', 'KeyE'); assert S(page, "S.tool") == 'erase'
    stroke(page, [(45, 35), (46, 35)]); assert VIS(page, 45, 35) == 0
    ime(page, 'ㅠ', 'KeyB'); assert S(page, "S.tool") == 'brush'
    size0 = S(page, "S.size"); ime(page, 'Process', 'BracketRight'); assert S(page, "S.size") > size0
    saved(page); st = STORED(page)
    assert st['review']['status'] == 'in_review' and st['persons'][0]['gt'] is not None and st['persons'][0]['ai'] == P(page, "async id => (await __potato.ts.data.get(id)).persons[0].ai", st['id'])

    # ---- 3) 사람 더하기: 한 화소는 한 사람만 ----
    page.click('.ts-side >> text=사람 더하기'); assert S(page, "[S.P.length, S.sel, E.p.pid, E.p.ai]") == [2, 1, 'p2', None]
    stroke(page, [(150, 170), (170, 170)])
    assert VIS(page, 160, 170, 1) == 1 and VIS(page, 160, 170, 0) == 0 and VIS(page, 160, 200, 0) == 1

    # ---- 4) 눌러서 고르기 (흉내 SAM: 누른 점 둘레 원, Alt = 빼기) ----
    P(page, "TSF.sam = true; TSF.r = 40")
    ime(page, 'ㅊ', 'KeyC'); assert S(page, "S.tool") == 'click'
    page.mouse.click(*scr(page, 270, 60)); page.wait_for_function("window.__tsDbg.S.P[1].vis[60 * 320 + 270] === 1", timeout=8000)
    assert VIS(page, 275, 60, 1) == 1 and VIS(page, 270, 80, 1) == 0
    page.keyboard.down('Alt'); page.mouse.click(*scr(page, 270, 60)); page.keyboard.up('Alt')
    page.wait_for_function("window.__tsDbg.S.P[1].vis[60 * 320 + 270] === 0", timeout=8000)
    ime(page, 'ㅠ', 'KeyB')

    # ---- 5) 부위: 숫자로 고르고, 사람 안으로만 칠해요 ----
    page.click('.ts-person >> nth=0'); ime(page, 'Process', 'Digit2'); assert S(page, "S.tab") == 'parts'
    ime(page, 'Process', 'Digit1'); assert S(page, "S.part") == 0          # 1 = 머리카락
    ime(page, 'Process', 'Digit1', shiftKey=True); assert S(page, "S.part") == 10   # Shift+1 = 왼쪽 허벅지
    ime(page, 'Process', 'Digit1')
    stroke(page, [(150, 80), (170, 80)]); stroke(page, [(250, 80), (270, 80)])
    assert LAB(page, 160, 80) == 1 and LAB(page, 260, 80) == 0   # 사람 밖은 안 칠해져요
    page.click('.ts-part >> text=몸통'); stroke(page, [(150, 230), (170, 230)]); assert LAB(page, 160, 230) == 4
    stroke(page, [(150, 230), (170, 230)], alt=True); assert LAB(page, 160, 230) == 0 and LAB(page, 160, 80) == 1   # 지우개는 고른 부위만
    page.click('.ts-side label.check >> text=빈 곳 보기')
    saved(page); g = STORED(page)['persons'][0]['gt']; assert set(g['parts']) == {'hair'} and g['partOrder'] == ['hair']

    # ---- 6) 관절: 끌기 → V → X(좌우) → G → Tab (탭은 Alt+3, 부위 탭에서는 숫자가 부위라서) ----
    ime(page, 'Process', 'Digit3', altKey=True); assert S(page, "S.tab") == 'kp'
    kp0 = S(page, "JSON.parse(JSON.stringify(E.p.gt.kp))")
    sx, sy = kp0['x'][5], kp0['y'][5]
    page.mouse.move(*scr(page, sx, sy)); page.mouse.down(); page.mouse.move(*scr(page, sx + 20, sy - 10), steps=6); page.mouse.up(); page.wait_for_timeout(80)
    k = S(page, "E.p.gt.kp"); assert S(page, "S.pt") == 5 and abs(k['x'][5] - (sx + 20)) < 1.5 and abs(k['y'][5] - (sy - 10)) < 1.5 and k['src'][5] == 1
    assert page.locator('.ts-tip').inner_text().startswith('왼쪽 어깨')
    ime(page, 'ㅍ', 'KeyV'); k = S(page, "E.p.gt.kp"); assert (k['v'][5], k['est'][5]) == (1, 0)   # 가려짐·자리 확실
    ime(page, 'ㅍ', 'KeyV'); k = S(page, "E.p.gt.kp"); assert (k['v'][5], k['est'][5]) == (1, 1)   # 가려짐·짐작
    ime(page, 'ㅍ', 'KeyV'); k = S(page, "E.p.gt.kp"); assert k['v'][5] == 0                      # 정답 없음
    ime(page, 'ㅍ', 'KeyV'); k = S(page, "E.p.gt.kp"); assert (k['v'][5], k['est'][5]) == (2, 0)   # 다시 보임
    ime(page, 'ㅍ', 'KeyV'); ime(page, 'ㅍ', 'KeyV')
    before = S(page, "JSON.parse(JSON.stringify(E.p.gt.kp))"); F = P(page, "__potato.ts.kp.FLIP")
    ime(page, 'ㅌ', 'KeyX'); k = S(page, "E.p.gt.kp")
    for i in range(17):
        for f in ('x', 'y', 'v', 'est'): assert k[f][i] == before[f][F[i]], (i, f)
    assert k['x'][23] == before['x'][23] and k['x'][91] == before['x'][91]   # 다른 묶음은 그대로
    assert k['v'][6] == 1 and k['est'][6] == 1   # 왼쪽 어깨의 '짐작'이 오른쪽 어깨로 옮겨 갔어요
    ime(page, 'ㅌ', 'KeyX', shiftKey=True); k2 = S(page, "E.p.gt.kp")
    assert all(k2['x'][i] == k['x'][F[i]] for i in range(133)) and k2['x'][91] == k['x'][112]
    ime(page, 'ㅌ', 'KeyX', shiftKey=True)
    ime(page, 'ㅎ', 'KeyG'); k = S(page, "E.p.gt"); assert k['kpGroups']['body'] == 'checked' and k['kp']['src'][0] == 2 and k['kp']['src'][5] == 1   # 안 고친 점 = 보고 그대로(2)
    ime(page, 'Tab', 'Tab'); assert S(page, "S.pt") == 6
    ime(page, 'Tab', 'Tab', shiftKey=True); assert S(page, "S.pt") == 5
    page.click('.ts-group >> nth=3 >> text=안 보여요'); assert S(page, "E.p.gt.kpGroups.lhand") == 'na'
    # 눈 상자 더하기 → 좌우
    page.click('.ts-side >> text=눈 상자 더하기'); n_eyes = S(page, "E.p.gt.eyes.length"); assert n_eyes >= 1
    page.locator('.ts-side .ts-row >> text=좌우').last.click(); assert S(page, "E.p.gt.eyes.at(-1).side") == 'r'
    # 차이 보기(D)에서는 고칠 수 없어요
    ime(page, 'ㅇ', 'KeyD'); assert S(page, "S.view") == 'diff'
    k = S(page, "E.p.gt.kp.x[0]"); x0, y0 = S(page, "[E.p.gt.kp.x[0], E.p.gt.kp.y[0]]")
    page.mouse.move(*scr(page, x0, y0)); page.mouse.down(); page.mouse.move(*scr(page, x0 + 30, y0), steps=4); page.mouse.up()
    assert S(page, "E.p.gt.kp.x[0]") == k
    ime(page, 'ㅇ', 'KeyD'); assert S(page, "S.view") == 'gt'

    # ---- 7) 앞뒤: 두 번째 사람을 앞으로 ----
    ime(page, 'Process', 'Digit4'); assert S(page, "S.tab") == 'order'
    assert S(page, "S.s.depth.personOrder") == ['p1', 'p2']
    page.locator('.ts-order >> nth=0').locator('li >> nth=1').locator('button[title="앞으로"]').click()
    assert S(page, "S.s.depth.personOrder") == ['p2', 'p1']
    page.click('.ts-order >> nth=0 >> li >> nth=0 >> button[title="뒤로"]'); assert S(page, "S.s.depth.personOrder") == ['p1', 'p2']

    # ---- 8) 검수: Ctrl+Enter → 안 본 묶음을 물어봐요 → 그래도 확정 ----
    ime(page, 'Process', 'Digit5'); assert S(page, "S.tab") == 'review'
    page.click('.ts-side label.check >> text=사람 수가 맞아요')
    ime(page, 'Enter', 'Enter', ctrlKey=True); page.wait_for_selector('.dlg >> text=확정할까요?')
    msg = page.locator('.dlg', has_text='확정할까요?').inner_text(); assert '얼굴' in msg and '안 보신 것 같아요' in msg, msg
    page.click('.dlg-foot >> text=그래도 확정'); wait_toast(page, '확정했어요. 마지막 샘플이에요')
    st = STORED(page); assert st['review']['status'] == 'confirmed' and st['split']['locked'] and st['revision'] == 1
    assert [p['pid'] for p in st['persons']] == ['p1', 'p2'] and st['persons'][1]['ai'] is None and st['review']['checks'] == {'count': True}
    assert '확정' in page.locator('.ts-head .ts-badge').inner_text()

    # ---- 9) 닫고 다시 열기 → 그대로 ----
    page.keyboard.press('Escape'); page.wait_for_selector('.ts-dlg', state='detached'); assert P(page, "window.__tsDbg") is None
    page.click('.char-room >> text=학습 데이터 모음…'); page.wait_for_selector('.ts-list-dlg .ts-item')
    assert '확정 1' in page.locator('.ts-list-dlg').inner_text()
    page.click('.ts-list-dlg .ts-open'); page.wait_for_function(DBG + " && window.__tsDbg.S.s")
    re = S(page, "[S.P.length, S.P[0].vis[30 * 320 + 30], S.P[1].vis[170 * 320 + 160], S.P[0].lab[80 * 320 + 160], E.p.gt.kp.src[5], E.p.gt.kpGroups.body, E.p.gt.kpGroups.lhand, S.s.review.status]")
    assert re == [2, 1, 1, 1, 1, 'checked', 'na', 'confirmed'], re
    # 확정 뒤 고치면 검수중, 판 +1
    stroke(page, [(20, 380), (30, 380)]); assert S(page, "S.s.review.status") == 'in_review' and S(page, "S.s.revision") == 2
    # 제외는 까닭이 있어야 해요 (Shift+Delete)
    ime(page, 'Delete', 'Delete', shiftKey=True); page.wait_for_selector('.dlg >> text=제외하는 까닭')
    page.fill('.dlg input.text', '시험 그림이에요'); page.click('.dlg-foot >> text=제외하기')
    wait_toast(page, '학습에서 뺐어요'); st = STORED(page); assert st['review']['status'] == 'excluded' and st['review']['excludeWhy'] == '시험 그림이에요'
    page.click('.ts-tab >> text=검수'); page.click('.ts-side >> text=검수중으로 되돌리기'); page.wait_for_timeout(150); assert STORED(page)['review']['status'] == 'in_review'
    page.keyboard.press('Escape'); page.wait_for_selector('.ts-dlg', state='detached')
    page.wait_for_selector('.ts-list-dlg .ts-item'); page.keyboard.press('Escape'); page.wait_for_selector('.ts-list-dlg', state='detached')   # 모음에서 연 창을 닫으면 모음으로 돌아와요

    # ---- 10) 같은 그림은 있던 샘플을, 다른 그림은 새 샘플을. PageUp / PageDown ----
    page.click('.char-item >> text=정답 고치기'); page.wait_for_selector('.dlg >> text=이미 있는 샘플'); page.click('.dlg-foot >> text=취소')
    P(page, "__potato.state.project.activeCanvas = __potato.state.project.canvases[1].id; __potato.emit()"); page.wait_for_timeout(200)
    P(page, "TSF.sam = false")
    page.click('.char-item >> text=정답 고치기'); page.wait_for_selector('.ts-dlg', timeout=20000); page.wait_for_function(DBG + " && window.__tsDbg.S.s && window.__tsDbg.S.ids.length === 2")
    id2 = S(page, "S.s.id"); assert S(page, "S.ids.indexOf(S.s.id)") == 1 and S(page, "S.s.review.status") == 'unreviewed'
    page.keyboard.press('PageUp'); page.wait_for_function("window.__tsDbg.S.s.id !== '%s'" % id2); assert S(page, "S.s.review.status") == 'in_review'
    page.keyboard.press('PageDown'); page.wait_for_function("window.__tsDbg.S.s.id === '%s'" % id2)
    page.keyboard.press('PageDown'); wait_toast(page, '마지막 샘플이에요')
    # 사람 지우기: AI가 찾은 사람은 기록으로 남아요 (removed)
    page.click('.ts-side button:text-is("지우기")'); page.click('.dlg-foot >> text=지우기'); assert S(page, "S.P.length") == 0
    saved(page); st = STORED(page); assert len(st['persons']) == 1 and st['persons'][0]['removed'] is True and st['persons'][0]['ai']['kp']
    page.keyboard.press('Control+z'); assert S(page, "S.P.length") == 1
    page.keyboard.press('Escape'); page.wait_for_selector('.ts-dlg', state='detached')

    # ---- 11) 사용법·명령 찾기·목록 ----
    help_ = P(page, "__potato.keys.help()"); names = [s[0] for s in help_]
    assert 'Training Studio (학습 데이터 만들기)' in names and any(r[0] == 'AI 정답 고치기 (학습 데이터)' for r in help_[0][1])
    sec = [s for s in help_ if s[0] == 'Training Studio (학습 데이터 만들기)'][0][1]; assert any('Ctrl+Enter' in r[1] for r in sec) and any('GTX 1650' in r[1] for r in sec)
    page.keyboard.press('Control+k'); page.fill('.pal-input', '학습'); txt = page.locator('.pal-list').inner_text()
    assert '이 레이어로 AI 정답 고치기 (학습 데이터)' in txt and '학습 데이터 모음…' in txt, txt
    page.keyboard.press('Escape')
    page.click('.char-room >> text=학습 데이터 모음…'); page.wait_for_selector('.ts-list-dlg .ts-item')
    assert page.locator('.ts-list-dlg .ts-item').count() == 2
    page.locator('.ts-list-dlg select[aria-label="상태로 거르기"]').select_option('confirmed'); page.wait_for_timeout(200); assert page.locator('.ts-list-dlg .ts-item').count() == 0
    page.locator('.ts-list-dlg select[aria-label="상태로 거르기"]').select_option('in_review'); page.wait_for_timeout(200); assert page.locator('.ts-list-dlg .ts-item').count() == 2
    assert not errs, errs
    br.close()
print('통과')
