# 흰칠 채우기 시험 (Shift+K, 검토 줄에서는 G): 테두리 안을 한 번에 메우고, 가장자리에 반투명한 틈이 남지 않는지 화소로 봐요
#   - 가리기 붓으로 마우스로 그린 고리(부드러운 가장자리) 안을 누르면: 고리 가운데선까지 모두 꽉 찬 흰칠, 고리 바깥은 그대로, 붓 자국과 같은 레이어, 한 번에 되돌리기
#   - 작은 틈(틈 메우기)은 막힌 것으로, 큰 틈은 새는 것을 막고 알림(틈이 있어요), 흰칠 테두리만 / 그림 선까지
#   - 그림 선(부드러운 검은 선 동그라미, 안쪽 점·잔선)까지: 선 안쪽은 꽉 차고 선 너머로는 넘치기만큼만
#   - 자동 흰칠 검토 줄의 G: 뒤집은 그림에 이어진 자동 흰칠 레이어에 메워지고, 학습 자료에서 그 흰칠의 부위를 따라가요. 손으로만 메운 곳은 고른 기본 부위
#   - 큰 그림판(줄여서 셈)도 틈 없이, 1216×832에서 걸린 시간
#   python3 -I tests/czfill.py
import os, sys
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, arg=None: page.evaluate(js, arg) if arg is not None else page.evaluate(js)
toasts = lambda page: page.evaluate("[...document.querySelectorAll('.toast')].map(t => t.innerText)")
PUT = "(async ids => { const P = __potato.packs; for (const f of P.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(%s)"
# 흉내 낸 자동 흰칠: 폭 240 그림은 가운데가 빈 네모 고리 하나(항문으로 찾음), 나머지는 못 찾음
CZ = """(() => { __potato.ai.aiHooks.czr.CZ.mask = async (src, j, say) => {
  const W = src.width, H = src.height, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#fff';
  if (W === 240) { g.fillRect(20, 40, 120, 100); g.clearRect(35, 55, 90, 70); return { canvas: c, found: 100, parts: [{ c: 'anus', u: 27 / 240, v: 90 / 180 }] }; }
  return { canvas: c, found: 0 }; }; })()"""
# 그림 만들기 (캔버스의 부드러운 선 그대로)
MK = """async ([name, w, h, kind, R]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), cx = w / 2, cy = h / 2;
  if (kind === 'gray') { g.fillStyle = 'rgb(180,180,180)'; g.fillRect(0, 0, w, h); }
  if (kind === 'green') { g.fillStyle = 'rgb(60,150,90)'; g.fillRect(0, 0, w, h); }
  if (kind === 'line') { g.fillStyle = 'rgb(90,140,200)'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgb(240,200,170)'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
    g.strokeStyle = '#000'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
    g.fillStyle = '#000'; g.beginPath(); g.arc(cx + R * 0.3, cy, 3, 0, 7); g.fill(); g.lineWidth = 1.5; g.beginPath(); g.arc(cx - R * 0.2, cy + R * 0.3, R * 0.2, 0.3, 2.5); g.stroke(); }
  const b = await new Promise(r => c.toBlob(r, 'image/png')); window.__mk = (window.__mk || []).concat([new File([b], name + '.png', { type: 'image/png' })]); }"""
AC = "__potato.state.project.canvases.find(c => c.id === __potato.state.project.activeCanvas)"
CV = lambda n: "__potato.state.project.canvases.find(c => c.name.startsWith('%s'))" % n
LAST = "(__potato.store.history.items.at(-1).s || 0)"
# 지금 그림판의 흰칠(그리기·가리기·자동 흰칠 레이어)을 합친 알파, 그림판 크기
HELP = """(() => {
  window.WA = async () => { const c = %s, wo = c.layers.filter(l => l.visible && (l.paint || l.cover)), a = new Uint8Array(c.w * c.h); if (!wo.length) return a;
    const f = await __potato.image.flatten({ ...c, bg: '', adj: undefined, layers: wo.map(l => ({ ...l, opacity: 1, blend: '', adj: undefined })) }), d = f.getContext('2d').getImageData(0, 0, c.w, c.h).data;
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3]; return a; };
  window.SEEN = async () => { const c = %s, f = await __potato.image.flatten(c); return f.getContext('2d').getImageData(0, 0, c.w, c.h).data; };
  window.KEEP = async () => { window.BEFORE = await WA(); };
  // 동그라미: d <= rin 안쪽의 가장 옅은 알파, 보이는 그림에서 가장 어두운 값(흰칠 위로 그림이 비치는지), d >= rout 바깥에서 바뀐 화소 수와 가장 진한 알파
  window.RING = async (cx, cy, rin, rout) => { const c = %s, a = await WA(), v = await SEEN(), B = window.BEFORE; let minIn = 255, seenIn = 255, changed = 0, maxOut = 0, nIn = 0;
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) { const i = y * c.w + x, d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d <= rin) { nIn++; minIn = Math.min(minIn, a[i]); seenIn = Math.min(seenIn, v[i * 4], v[i * 4 + 1], v[i * 4 + 2]); }
      if (d >= rout) { if (B && a[i] !== B[i]) changed++; maxOut = Math.max(maxOut, a[i]); } }
    return { minIn, seenIn, changed, maxOut, nIn }; };
  // 네모: 안쪽 [x0,y0,x1,y1)의 가장 옅은 알파, 바깥 네모 밖에서 바뀐 화소 수
  window.BOX = async (inn, out) => { const c = %s, a = await WA(), B = window.BEFORE; let minIn = 255, changed = 0;
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) { const i = y * c.w + x;
      if (x >= inn[0] && x < inn[2] && y >= inn[1] && y < inn[3]) minIn = Math.min(minIn, a[i]);
      if ((x < out[0] || x >= out[2] || y < out[1] || y >= out[3]) && B && a[i] !== B[i]) changed++; }
    return { minIn, changed }; };
  window.API = { flatten: __potato.image.flatten, layerFromBlob: __potato.image.layerFromBlob };
})()""" % (AC, AC, AC, AC)
HK = "__potato.ai.aiHooks.czl"

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text="예"')
    page.wait_for_function("__potato.ai && __potato.ai.aiHooks.czr && __potato.ai.aiHooks.czl && __potato.packs && __potato.store && __potato.image && __potato.keys")
    P(page, PUT % "['czWasm', 'czM_deep', 'czM_deepn', 'czM_segN', 'czM_samE', 'czM_samD']"); P(page, CZ)
    for a in [['고리', 400, 300, 'gray', 0], ['틈', 400, 300, 'gray', 0], ['선', 400, 300, 'line', 80], ['네모', 240, 180, 'green', 0], ['큰선', 1216, 832, 'line', 300], ['아주큰', 3000, 2000, 'line', 700]]: P(page, MK, a)
    P(page, "__potato.image.importFiles(window.__mk)"); page.wait_for_function("__potato.state.project.canvases.length === 6", timeout=30000); page.wait_for_timeout(300)
    P(page, HELP)
    box = page.locator('.viewport').bounding_box()
    def S(x, y):
        v = P(page, "(() => { const v = __potato.image.view; return [v.zoom, v.ox, v.oy]; })()"); return box['x'] + v[1] + x * v[0], box['y'] + v[2] + y * v[0]
    def rec(fn, ms=15000):   # 일을 하고 새 기록이 남을 때까지 기다려요
        s0 = P(page, LAST); fn(); page.wait_for_function(LAST + " > %d" % s0, timeout=ms); page.wait_for_timeout(80)
    def show(n): P(page, "__potato.image.showCanvas(%s.id)" % CV(n)); page.wait_for_timeout(250)
    label = lambda: P(page, "__potato.store.history.items[__potato.store.history.at].label")
    def arc(cx, cy, r, a0, a1, n=120):   # 가리기 붓으로 동그라미(또는 호)를 마우스로 그어요
        import math
        pts = [(cx + r * math.cos(a0 + (a1 - a0) * i / n), cy + r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]
        def go():
            page.mouse.move(*S(*pts[0])); page.mouse.down()
            for p in pts[1:]: page.mouse.move(*S(*p))
            page.mouse.up()
        rec(go)
    def click(x, y): page.mouse.click(*S(x, y))
    focus = lambda: page.locator('canvas.viewport').focus()

    # ---- 0) 도구와 키: G, 위쪽 줄의 칸들 ----
    assert P(page, "[__potato.keys.keysOf('tool.cfill'), __potato.keys.keysOf('tool.fill')]") == ['Shift+K', 'G']   # G는 그대로 채우기(페인트통)
    assert P(page, "__potato.cmds().filter(c => c.keys === 'Shift+K' && (!c.room || c.room === 'image')).map(c => c.id)") == ['tool.cfill']
    show('고리'); focus(); page.keyboard.press('Shift+K'); assert P(page, "__potato.image.view.tool") == 'cfill'
    bar = page.locator('.optbar').text_content()   # 화면이 좁으면 이름 일부는 숨어요 (tests/polish.py)
    for t in ['흰칠 채우기', '경계로 볼 것', '허용 범위', '틈 메우기', '경계 넘치기']: assert t in bar, bar
    assert page.locator('.tool[aria-label="흰칠 채우기 (Shift + K)"]').count() == 1
    page.select_option('.optbar select[aria-label="경계로 볼 것"]', 'white'); page.wait_for_timeout(100)
    assert '허용 범위' not in page.locator('.optbar').inner_text() and P(page, "__potato.settings.get('paint').cfmode") == 'white'
    page.select_option('.optbar select[aria-label="경계로 볼 것"]', 'pic'); page.wait_for_timeout(100)
    o = P(page, "__potato.settings.get('paint')"); assert o['cfmode'] == 'pic' and o.get('cfgap', 2) == 2 and o.get('cfgrow', 2) == 2

    # ---- 1) 가리기 붓으로 그린 고리 안을 누르면: 꽉 찬 흰칠, 고리 바깥은 그대로 ----
    P(page, "__potato.settings.set('paint', { ...__potato.settings.get('paint'), cover: 'white', cshape: 'brush', csize: 16, csoft: 20, ccolor: '#ffffff' })")
    focus(); page.keyboard.press('k'); arc(200, 150, 80, 0, 6.2832)
    assert label() == '흰칠' and P(page, AC + ".layers.length") == 2
    P(page, "KEEP()"); r0 = P(page, "RING(200, 150, 80, 89)")
    assert r0['minIn'] == 0, r0   # 채우기 전에는 안쪽이 비었고, 고리의 부드러운 안쪽 가장자리도 반투명해요
    edge = P(page, "(async () => { const a = await WA(), c = %s; let n = 0; for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) { const d = Math.hypot(x + .5 - 200, y + .5 - 150), v = a[y * c.w + x]; if (d < 80 && v > 0 && v < 255) n++; } return n; })()" % AC)
    assert edge > 100, edge   # 붓의 부드러운 가장자리 (이것이 예전의 '살짝 비치는 경계')
    focus(); page.keyboard.press('Shift+K'); n0 = P(page, "__potato.store.history.items.length")
    rec(lambda: click(200, 150)); assert label() == '흰칠 채우기' and P(page, "__potato.store.history.items.length") == n0 + 1
    assert P(page, AC + ".layers.length") == 2   # 붓 자국과 같은 그리기 레이어 (따로 레이어를 만들지 않아요: 이음매가 없어요)
    r1 = P(page, "RING(200, 150, 80, 89)"); print('고리:', r1)
    assert r1['minIn'] == 255 and r1['seenIn'] >= 250, r1   # 고리 가운데선 안쪽은 모든 화소가 완전히 불투명한 흰칠, 그림이 비치지 않아요
    assert r1['changed'] == 0, r1   # 고리 바깥(가운데선 + 붓 반지름 + 넘치기보다 먼 곳)은 그대로
    # 학습 자료: 손으로 칠한 흰칠 하나 (고른 기본 부위), 고리와 채운 곳이 한 덩어리
    objs = P(page, "%s.sample(%s, { paint: true, cls: 'vagina' }).then(r => r.objs.map(o => ({ c: o.c, box: o.box })))" % (HK, AC))
    assert len(objs) == 1 and objs[0]['c'] == 'vagina', objs
    bx = objs[0]['box']; assert abs((bx[2] - bx[0]) * 400 - 176) < 8 and abs((bx[3] - bx[1]) * 300 - 176) < 8, bx
    # 한 번에 되돌리기
    focus(); page.keyboard.press('Control+z'); page.wait_for_function("RING(200, 150, 80, 89).then(r => r.minIn === 0)")
    assert label() == '흰칠'
    page.keyboard.press('Control+y'); page.wait_for_function("RING(200, 150, 80, 89).then(r => r.minIn === 255)")
    # 이미 흰칠된 곳을 누르면 알려 줘요
    s0 = P(page, LAST); click(200 + 80, 150); page.wait_for_timeout(300)
    assert P(page, LAST) == s0 and any('벌써 흰칠' in t for t in toasts(page)), toasts(page)

    # ---- 2) 틈: 작은 틈은 막힌 것으로, 큰 틈은 새지 않게 알림 ----
    show('틈'); focus(); page.keyboard.press('k')
    import math
    gapA = 2 * math.asin((16 + 6) / 2 / 80)   # 붓 끝 사이 6px 틈
    arc(200, 150, 80, gapA / 2, 2 * math.pi - gapA / 2)
    P(page, "KEEP()"); focus(); page.keyboard.press('Shift+K')
    P(page, "__potato.settings.set('paint', { ...__potato.settings.get('paint'), cfgap: 0 })")
    s0 = P(page, LAST); click(200, 150); page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('틈이 있는 것 같아요'))")
    assert P(page, LAST) == s0 and P(page, "RING(200, 150, 80, 89)")['changed'] == 0   # 그림판이 그대로예요
    tt = [t for t in toasts(page) if '틈이 있는 것 같아요' in t][0]; assert '틈 메우기' in tt and '가리기 붓' in tt, tt
    P(page, "__potato.settings.set('paint', { ...__potato.settings.get('paint'), cfgap: 5 })")
    rec(lambda: click(200, 150)); r2 = P(page, "RING(200, 150, 72, 89)"); print('틈 메우기:', r2)
    assert r2['minIn'] == 255 and r2['changed'] < 80, r2   # 틈 밖으로는 몇 화소만
    # 흰칠 테두리만: 그림 선이 없어도 흰칠 고리로 막혀요 (위 고리 그림판)
    P(page, "__potato.settings.set('paint', { ...__potato.settings.get('paint'), cfgap: 2, cfmode: 'white' })")
    show('고리'); focus(); page.keyboard.press('Control+z'); page.wait_for_function("RING(200, 150, 80, 89).then(r => r.minIn === 0)"); P(page, "KEEP()")
    rec(lambda: click(200, 150)); r3 = P(page, "RING(200, 150, 80, 89)"); assert r3['minIn'] == 255 and r3['changed'] == 0, r3
    # 흰칠 테두리만인데 흰칠이 없는 곳(바깥)을 누르면 그림 전체로 번지니 알림
    s0 = P(page, LAST); click(20, 20); page.wait_for_timeout(400); assert P(page, LAST) == s0
    assert any('틈이 있는 것 같아요' in t and '그림 선까지' in t for t in toasts(page)), toasts(page)
    P(page, "__potato.settings.set('paint', { ...__potato.settings.get('paint'), cfmode: 'pic' })")

    # ---- 3) 그림 선까지: 부드러운 검은 선(3px) 동그라미 안. 안쪽 점·잔선도 메우고, 선 너머로는 넘치기만큼만 ----
    show('선'); P(page, "KEEP()"); focus(); page.keyboard.press('Shift+K')
    rec(lambda: click(170, 140)); r4 = P(page, "RING(200, 150, 80, 85.5)"); print('그림 선:', r4)
    assert r4['minIn'] == 255 and r4['seenIn'] >= 250 and r4['maxOut'] == 0, r4   # 선 가운데까지 꽉, 선 바깥 가장자리(81.5) + 넘치기 2 + 대각선 여유 너머는 0
    # 넘치기를 4로 올리면 3px 선 전체(바깥 가장자리 81.5까지)를 덮고, 그 너머로는 여전히 넘치기만큼만
    focus(); page.keyboard.press('Control+z'); page.wait_for_function("RING(200, 150, 80, 85.5).then(r => r.minIn === 0)")
    P(page, "__potato.settings.set('paint', { ...__potato.settings.get('paint'), cfgrow: 4 })")
    rec(lambda: click(170, 140)); r4b = P(page, "RING(200, 150, 81.5, 88)"); print('그림 선, 넘치기 4:', r4b)
    assert r4b['minIn'] == 255 and r4b['maxOut'] == 0, r4b
    P(page, "__potato.settings.set('paint', { ...__potato.settings.get('paint'), cfgrow: 2 })")
    objs = P(page, "%s.sample(%s, { paint: true, cls: 'nipple' }).then(r => r.objs.map(o => o.c))" % (HK, AC)); assert objs == ['nipple'], objs

    # ---- 4) 자동 흰칠 검토 줄의 G: 뒤집은 그림에 이어진 자동 흰칠에 메우고, 학습 자료에서 그 부위를 따라가요 ----
    show('네모'); cid = P(page, AC + ".id")
    P(page, "__potato.ai.aiHooks.czr.censorTabs(['%s'])" % cid)
    page.wait_for_function("__potato.ai.jobs.some(j => j.key === 'czTabs' && j.state === 'done')", timeout=20000); page.wait_for_timeout(300)
    assert P(page, AC + ".layers.length") == 2 and P(page, AC + ".layers[1].link.kind") == 'censor'
    P(page, "__potato.image.pickLayer(%s.layers[0].id)" % AC); rec(lambda: P(page, "__potato.run('layer.flipX')"))   # 흰칠이 따라가요: 고리는 x 100~220
    P(page, "KEEP()"); b0 = P(page, "BOX([115, 55, 205, 125], [100, 40, 220, 140])"); assert b0['minIn'] == 0
    assert '채우기' in page.locator('.czr-strip').inner_text()
    focus(); page.keyboard.press('g')
    assert P(page, "__potato.image.view.tool") == 'cfill' and P(page, "__potato.store.layerOf().name").endswith('흰칠')
    rec(lambda: click(160, 90)); b1 = P(page, "BOX([115, 55, 205, 125], [98, 38, 222, 142])"); print('검토 줄:', b1)
    assert b1['minIn'] == 255 and b1['changed'] == 0, b1   # 뒤집힌 자리에 그대로, 바깥으로는 안 새요
    assert P(page, AC + ".layers.length") == 2 and label() == '흰칠 채우기'   # 자동 흰칠 레이어에 더해요
    objs = P(page, "%s.sample(%s, { paint: true, cls: 'penis' }).then(r => r.objs.map(o => o.c))" % (HK, AC)); assert objs == ['anus'], objs   # 자동 흰칠에 붙여 메운 곳은 그 부위
    focus(); page.keyboard.press('Control+z'); page.wait_for_function("BOX([115, 55, 205, 125], [100, 40, 220, 140]).then(r => r.minIn === 0)")

    # ---- 5) 큰 그림판: 1216×832 걸린 시간, 아주 큰 그림판(줄여서 셈)도 틈 없이 ----
    show('큰선'); P(page, "KEEP()")
    t = []
    for i in range(3):
        if i: P(page, "__potato.run('edit.undo')"); page.wait_for_function("RING(608, 416, 290, 2000).then(r => r.minIn === 0)")
        t.append(P(page, "__potato.image.coverFill(%s, { x: 470, y: 416 }, API).then(r => [r.calc, r.ms])" % AC))
    page.wait_for_timeout(200); r5 = P(page, "RING(608, 416, 300, 304.5)"); print('1216×832 채우기 ms:', t, r5)
    assert r5['minIn'] == 255 and r5['maxOut'] == 0, r5
    assert min(x[0] for x in t) < 600 and min(x[1] for x in t) < 1200, t   # 셈(calc)과 레이어에 얹어 기록하기까지(ms)
    show('아주큰'); P(page, "KEEP()")
    r6x = P(page, "__potato.image.coverFill(%s, { x: 1400, y: 1000 }, API)" % AC); page.wait_for_timeout(200)
    r6 = P(page, "RING(1500, 1000, 700, 708)"); print('3000×2000:', r6x, r6)
    assert r6x['ok'] and r6['minIn'] == 255 and r6['maxOut'] == 0, r6

    assert not errs, errs
    br.close()
print('흰칠 채우기 시험 통과')
