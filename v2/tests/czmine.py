# 내 검열 모델(찾기·빠르게·정밀하게)이 다시 켜도 남는지 보는 시험
#   - 세 모델을 넣고 다시 켜면 그대로 (넣은 기록은 설정과 저장 공간 두 곳에)
#   - 설정에서 기록이 사라져도(설치판을 닫을 때 덜 써짐, 저장 공간이 꽉 참) 켤 때 저장 공간의 기록으로 되살려요
#   - 예전 판(기록이 설정에만 있던 때)에 넣은 모델 파일만 남았으면 그 파일로 되살려요
#   - 모델 파일이 없는 자리는 기본 모델로 돌리고 알려 줘요. 지운 모델은 되살아나지 않아요
#   - 여러 파일 한 번에 넣기, 다른 탭이 적은 설정을 덮어쓰지 않기, 설정을 못 적으면 한 번 알리기
#   - 내 모델을 올리다 실패하면 바로 '다시 넣어 주세요'라고 하지 않고 일꾼을 새로 만들어 한 번 더 해 봐요
#   python3 -I tests/czmine.py
import base64, os, tempfile
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
BLANK = os.path.join(tempfile.mkdtemp(), 'blank.html'); open(BLANK, 'w').write('<!doctype html><title>blank</title>')
P = lambda page, js: page.evaluate(js)
def varint(n):
    o = b''
    while True:
        b = n & 127; n >>= 7; o += bytes([b | (128 if n else 0)])
        if not n: return o
ld = lambda f, b: varint(f * 8 + 2) + varint(len(b)) + b
def onnx(kind, meta=()):   # 머리만 흉내 낸 ONNX (흉내 일꾼이 producer 이름 FAKE:…로 결과 모양을 골라요)
    return b'\x08\x09' + ld(2, ('FAKE:' + kind).encode()) + ld(7, b'\x0a\x01x' * 50) + ld(8, b'\x08\x14') + b''.join(ld(14, ld(1, k.encode()) + ld(2, v.encode())) for k, v in meta)
DETN = ('names', "{0: 'nipple_f', 1: 'penis', 2: 'pussy'}")
SEGN = ('names', "{0: 'anus', 1: 'nipple', 2: 'penis', 3: 'vagina', 4: 'female face', 5: 'male face', 6: 'pubic hair'}")
FILES = {'det': onnx('det', [DETN, ('imgsz', '[640, 640]')]), 'segN': onnx('seg', [SEGN, ('imgsz', '[640, 640]')]), 'segM': onnx('seg', [SEGN, ('imgsz', '[1280, 1280]')])}
NAMES = {'det': '내-찾기.onnx', 'segN': '내-빠르게.onnx', 'segM': '내-정밀하게.onnx'}
PUT = "(async ids => { const P = __potato.packs; for (const f of P.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })(%s)"
# 흉내 일꾼: 올리기를 적어 두고(window.L), FAILS[key]가 남아 있으면 그만큼 올리기를 실패시켜요
FAKE = """(() => { window.L = []; window.FAILS = {}; __potato.ai.aiFake(async m => {
    if (m.t === 'init') return { ep: 'wasm', threads: 1 };
    if (m.t === 'load') { L.push([m.key, m.bytes.byteLength]); if (FAILS[m.key] > 0) { FAILS[m.key]--; throw new Error('Error: Can\\'t create a session. ERROR_CODE: 1, ERROR_MESSAGE: something odd'); } return { ep: 'wasm' }; }
    if (m.t === 'probe') { const k = (new TextDecoder().decode(m.bytes).match(/FAKE:(\\w+)/) || [])[1], A = 40 * 52 + 20 * 26 + 10 * 13;
      const o = { det: [[1, 7, A]], seg: [[1, 43, A], [1, 32, 80, 104]] }[k];
      return { inputs: ['images'], outputs: o.map((_, i) => 'output' + i), runs: [o.map((d, i) => ({ name: 'output' + i, dims: d }))] }; }
    throw new Error('흉내 못 냄 ' + m.t); }); })()"""
HK = "__potato.ai.aiHooks.czl"
READY = "__potato.ai && __potato.ai.aiHooks && __potato.ai.aiHooks.czl && __potato.packs && __potato.store"
toasts = lambda page: P(page, "[...document.querySelectorAll('.toast')].map(t => t.innerText)")
names = lambda page: {k: v['name'] for k, v in (P(page, "__potato.settings.get('czMine')") or {}).items()}

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    ctx = br.new_context(viewport={'width': 1440, 'height': 860})
    errs = []
    def open_app(first=False):
        page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(PAGE)
        if first: page.click('text="예"')
        page.wait_for_function(READY); P(page, FAKE); P(page, HK + ".mineReady()")
        return page
    def offline(js):   # 앱을 닫은 채로 같은 저장 공간(file://)을 고쳐요: 닫을 때 앱이 설정을 다시 적어도 섞이지 않게
        q = ctx.new_page(); q.goto('file://' + BLANK); r = q.evaluate(js); q.close(); return r
    IDB = """(op => new Promise((res, rej) => { const r = indexedDB.open('pote'); r.onsuccess = () => { const t = r.result.transaction('blobs', 'readwrite'), o = t.objectStore('blobs'); const q = op(o); t.oncomplete = () => { r.result.close(); res(q && q.result !== undefined ? (q.result instanceof Blob ? q.result.size : q.result) : null); }; t.onerror = () => rej(t.error); }; r.onerror = () => rej(r.error); }))"""
    LS = "JSON.parse(localStorage.getItem('pote.settings') || '{}')"

    page = open_app(True)
    P(page, PUT % "['czWasm', 'czM_deep', 'czM_deepn', 'czM_segN', 'czM_segM', 'czM_samE', 'czM_samD']")
    def add_many(page, slots):
        arr = ','.join("new File([Uint8Array.from(atob('%s'), c => c.charCodeAt(0))], '%s')" % (base64.b64encode(FILES[s]).decode(), NAMES[s]) for s in slots)
        return P(page, "%s.addMany([%s])" % (HK, arr))

    # ---- 1) 여러 개 한 번에 넣기 → 자리는 알아서 ----
    assert add_many(page, ['det', 'segN', 'segM']) == 3
    page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.innerText.includes('내 흰칠 모델 3개를 넣고 켰어요'))")
    assert names(page) == NAMES, names(page)
    info = P(page, "__potato.store.idb.get('blobs', 'czmine:info')"); assert sorted(info['m']) == ['det', 'segM', 'segN'] and info['at'] == P(page, "__potato.settings.get('czMineAt')"), info
    page.close()

    # ---- 2) 그냥 다시 켜면 그대로, 알림 없음 ----
    page = open_app(); assert names(page) == NAMES and not any('되살렸어요' in t for t in toasts(page))
    assert P(page, "['det','segN','segM'].map(s => %s.useMine(s))" % HK) == [True, True, True]
    P(page, "L.length = 0"); P(page, "__potato.ai.aiLoad('deep').then(() => __potato.ai.aiLoad('segN')).then(() => __potato.ai.aiLoad('segM'))")
    assert P(page, "L") == [['deep', len(FILES['det'])], ['segN', len(FILES['segN'])], ['segM', len(FILES['segM'])]], P(page, "L")
    page.close()

    # ---- 3) 설정에서 기록이 사라져도 (설치판을 닫을 때 덜 써짐) 켤 때 되살려요 ----
    offline("(() => { const d = %s; delete d.czMine; delete d.czMineAt; localStorage.setItem('pote.settings', JSON.stringify(d)); return 1; })()" % LS)
    assert 'czMine' not in offline(LS)
    page = open_app()
    assert names(page) == NAMES, names(page)
    page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.innerText.includes('사라졌던 내 흰칠 모델') && t.innerText.includes('정밀 모양 모델'))")
    assert P(page, "['det','segN','segM'].map(s => %s.useMine(s))" % HK) == [True, True, True]
    page.close()
    assert sorted(offline(LS)['czMine']) == ['det', 'segM', 'segN']

    # 설정이 예전 모양으로 돌아간 경우(정밀하게를 꺼 둔 기록이 사라짐): 새 기록(저장 공간)을 따라요
    page = open_app(); P(page, "%s.setMine('segM', false)" % HK); assert P(page, "%s.useMine('segM')" % HK) is False; page.close()
    offline("(() => { const d = %s; d.czMine.segM.on = true; d.czMineAt = 1; localStorage.setItem('pote.settings', JSON.stringify(d)); return 1; })()" % LS)
    page = open_app(); assert P(page, "%s.useMine('segM')" % HK) is False and P(page, "%s.useMine('det')" % HK) is True; P(page, "%s.setMine('segM', true)" % HK); page.close()

    # ---- 4) 예전 판(베타 16)에 넣어서 기록은 사라지고 파일만 남았을 때: 파일로 되살려요 ----
    offline("(() => { const d = %s; delete d.czMine; delete d.czMineAt; localStorage.setItem('pote.settings', JSON.stringify(d)); return 1; })()" % LS)
    offline(IDB + "(o => o.delete('czmine:info'))")
    page = open_app()
    m = P(page, "__potato.settings.get('czMine')"); assert sorted(m) == ['det', 'segM', 'segN'] and all(v['on'] and v['name'] == NAMES[k] for k, v in m.items()), m   # 파일에 적어 둔 이름으로 되살려요
    assert m['segM']['size'] == len(FILES['segM'])
    page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.innerText.includes('다시 넣지 않아도 돼요'))")
    P(page, "L.length = 0"); P(page, "__potato.ai.aiLoad('deep')"); assert P(page, "L") == [['deep', len(FILES['det'])]]
    page.close()

    # ---- 5) 모델 파일이 없는 자리: 기본 모델로 돌리고 알려요 ----
    offline(IDB + "(o => o.delete('czmine:segM'))")
    page = open_app()
    assert sorted(P(page, "__potato.settings.get('czMine')")) == ['det', 'segN']
    page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.innerText.includes('정밀 모양 모델 파일이 저장 공간에 없어서 기본 모델로'))")
    # 지운 모델은 다시 켜도 되살아나지 않아요 (지우다 남은 파일도 정리해요)
    P(page, "%s.dropMine('segN')" % HK); assert sorted(P(page, "__potato.settings.get('czMine')")) == ['det']
    page.close()
    offline(IDB + "(o => o.put(new Blob([new Uint8Array(77)]), 'czmine:segN'))")   # 지우다 남은 파일 흉내
    page = open_app()
    assert sorted(P(page, "__potato.settings.get('czMine')")) == ['det'] and P(page, "__potato.store.idb.get('blobs', 'czmine:segN').then(b => !!b)") is False
    assert not any('되살렸어요' in t for t in toasts(page))

    # ---- 6) 내 모델이 한 번 실패해도 일꾼을 새로 만들어 한 번 더 (예전에는 바로 '다시 넣어 주세요') ----
    P(page, "__potato.ai.aiReset(); L.length = 0; FAILS.deep = 1")
    assert P(page, "__potato.ai.aiLoad('deep').then(() => 'ok', e => e.message)") == 'ok'
    assert P(page, "L.map(x => x[0])") == ['deep', 'deep']
    P(page, "__potato.ai.aiReset(); L.length = 0; FAILS.deep = 5")
    msg = P(page, "__potato.ai.aiLoad('deep').then(() => 'ok', e => e.message)")
    assert msg.startswith('내 찾기 모델을 불러오지 못했어요. 자동 흰칠을 한 번 더 눌러 보고') and '내 흰칠 모델에서 기본 모델로 바꿔' in msg, msg
    # 파일이 없으면 다시 해 봐도 같아서 바로 알려요
    P(page, "__potato.ai.aiReset(); L.length = 0; FAILS.deep = 0")
    P(page, "__potato.store.idb.del('blobs', 'czmine:det')")
    msg = P(page, "__potato.ai.aiLoad('deep').then(() => 'ok', e => e.message)")
    assert '찾기 모델 파일이 저장 공간에 없어요' in msg and P(page, "L") == [], (msg, P(page, "L"))

    # ---- 7) 다른 탭이 적은 설정을 덮어쓰지 않아요 ----
    P(page, "(() => { const d = JSON.parse(localStorage.getItem('pote.settings')); d.czMine = { segN: { name: '다른 탭.onnx', size: 1, at: 1, on: true } }; d.otherTab = 7; localStorage.setItem('pote.settings', JSON.stringify(d)); })()")
    P(page, "__potato.settings.set('theme', 'light')")
    d = P(page, LS); assert d['theme'] == 'light' and d['otherTab'] == 7 and list(d['czMine']) == ['segN'], d
    P(page, "__potato.settings.set('czMine', {})"); assert P(page, LS)['czMine'] == {}   # 이 탭에서 바꾼 것은 이 탭 값으로
    P(page, "__potato.settings.set('theme', 'dark')")

    # ---- 8) 설정을 못 적으면 한 번만 알려요 (오래된 오류 기록은 줄여 보고) ----
    P(page, "localStorage.setItem('pote.errlog', JSON.stringify(Array.from({ length: 300 }, (_, i) => ({ t: i, msg: 'x' }))))")
    P(page, "(() => { const f = Storage.prototype.setItem; window.__realSet = f; Storage.prototype.setItem = function (k, v) { if (k === 'pote.settings') throw new DOMException('full', 'QuotaExceededError'); return f.call(this, k, v); }; })()")
    P(page, "__potato.settings.set('newW', 1111); __potato.settings.set('newW', 1112)")
    assert P(page, "__potato.settings.get('newW')") == 1112   # 이번 실행 동안은 그대로
    page.wait_for_function("[...document.querySelectorAll('.toast')].filter(t => t.innerText.includes('설정 칸이 꽉 차서 설정을 그곳에 적지 못했어요')).length === 1")
    assert P(page, "JSON.parse(localStorage.getItem('pote.errlog')).length") in (100, 101)   # 줄인 100개 + 방금 남긴 알림 하나 (알림은 하루 한 번인지 본 뒤에 떠요)
    P(page, "(() => { Storage.prototype.setItem = window.__realSet; })()")
    P(page, "__potato.settings.set('newH', 2222)"); d = P(page, LS); assert d['newW'] == 1112 and d['newH'] == 2222, d   # 다시 적을 수 있게 되면 못 적은 칸까지 함께
    page.close()

    assert not errs, errs
    br.close()
print('czmine ok')
