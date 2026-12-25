"""붓질 저장 실패, 복구용 백업, 재시도. 새로 만든 브라우저 프로필만 사용한다."""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import json
from playwright.sync_api import sync_playwright

URL = (Path(__file__).resolve().parents[2] / 'dist/v2/index.html').as_uri()
READY = 'window.__potato && __potato.store && __potato.image'
PIXEL = """async () => {
  const a = __potato, c = a.state.project.canvases[0], f = await a.image.flatten(c);
  return [...f.getContext('2d').getImageData(320, 240, 1, 1).data];
}"""
ID = '__potato.state.project.canvases[0].layers.at(-1).mediaId'
DISK = """async () => {
  const a = __potato, p = await a.store.idb.get('projects', a.state.project.id);
  return p.canvases[0].layers.at(-1).mediaId;
}"""


def start(browser):
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
    page = ctx.new_page()
    page.route('https://**', lambda route: route.abort())
    page.set_default_timeout(12000)
    page.goto(URL)
    page.wait_for_function(READY)
    page.click('text="아니요"')
    return page


def blank(page):
    page.evaluate("__potato.run('canvas.new')")
    page.fill('.dlg input[aria-label="폭"]', '640')
    page.fill('.dlg input[aria-label="높이"]', '480')
    page.click('.dlg >> text="만들기"')
    page.wait_for_function("__potato.state.project.canvases.length === 1 && __potato.state.bitmaps.size >= 1")
    assert page.evaluate('__potato.store.saveNow()')
    assert page.evaluate(PIXEL) == [255, 255, 255, 255]


def stroke(page):
    old = page.evaluate(ID)
    page.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")   # 쌓인 오류 알림을 누르면 오류 기록이 열려요. 붓질이 알림을 누르지 않게 치워요
    page.keyboard.press('p')
    x, y = page.evaluate("""() => {
      const v = __potato.image.view, r = document.querySelector('.viewport').getBoundingClientRect();
      return [r.left + v.ox + 320 * v.zoom, r.top + v.oy + 240 * v.zoom];
    }""")
    page.mouse.move(x - 35, y)
    page.mouse.down()
    page.mouse.move(x + 35, y, steps=6)
    page.mouse.up()
    page.wait_for_function('id => ' + ID + ' !== id', arg=old)
    return page.evaluate(ID)


def check_zip(browser, page, path, expected, name=None):
    with page.expect_download() as dl:
        page.evaluate("__potato.run('file.backup')")
    dl.value.save_as(path)
    with ZipFile(path) as z:
        assert z.testzip() is None
        p = json.loads(z.read(next(k for k in z.namelist() if k.startswith('projects/'))))
        assert p['canvases'][0]['layers'][-1]['mediaId'] == expected
        assert 'blobs/' + expected in z.namelist()
        if name:
            assert p['name'] == name
    other = start(browser)
    with other.expect_file_chooser() as fc:
        other.evaluate("__potato.run('file.restore')")
    fc.value.set_files(path)
    other.wait_for_function("id => __potato.state.project.id === id", arg=p['id'])
    assert other.evaluate(PIXEL) == [17, 17, 17, 255]
    other.context.close()


def exercise(browser, path):
    page = start(browser)
    ev = page.evaluate
    blank(page)
    old = ev(DISK)
    ev("""() => {
      const db = __potato.store.idb, put = db.put;
      window.block = 'png';
      db.put = async (s, k, v) => {
        if ((block === 'png' && s === 'blobs' && v.type === 'image/png') ||
            (block === 'project' && s === 'projects') ||
            (block === 'thumb' && s === 'blobs' && k.startsWith('t:')))
          throw new DOMException('시험용 저장 오류', 'QuotaExceededError');
        return put(s, k, v);
      };
    }""")
    ev("window.__poteHeavy = 1000")   # 저장 못 한 그림이 조금만 쌓여도 알리게 (시험용)
    new = stroke(page)
    assert ev('__potato.store.saveNow()') is False, '필수 PNG 쓰기 실패를 저장 성공으로 처리함'
    page.wait_for_selector('.toast.err:has-text("저장하지 못한 그림이 메모리에")')   # 지우지 않고 백업하라고 알려요
    assert ev('__potato.store.failedHeld()') > 1000
    assert ev('!__potato.state.saved && !!__potato.state.saveErr')
    assert page.locator('.st-save').inner_text() == '작업 저장 못 함'
    assert ev(DISK) == old and ev(PIXEL) == [17, 17, 17, 255]
    assert ev("async () => {try {await __potato.store.newProject('다른 작업'); return false} catch {return true}}")
    assert ev(ID) == new
    check_zip(browser, page, path, new)
    assert ev(DISK) == old and not ev('__potato.state.saved')
    ev("__potato.store.undo()"); page.wait_for_function('id => ' + ID + ' !== id', arg=new)
    ev("id => { const b = __potato.state.bitmaps.get(id); if (b && b.close) b.close(); __potato.state.bitmaps.delete(id); }", new)   # 화면 그림이 메모리에서 내려간 경우
    ev("__potato.store.redo()"); page.wait_for_function('id => ' + ID + ' === id && __potato.state.bitmaps.has(id)', arg=new)
    assert ev(PIXEL) == [17, 17, 17, 255], '저장 못 한 획을 되돌렸다 다시 하면 사라짐'
    print('통과 · 실패 표시, 직전 저장본 보호, 전환 방지, 복구 ZIP을 새 프로필에서 복원')
    ev("window.block = ''")
    assert ev('__potato.store.saveNow()') and not ev('__potato.state.saveErr')
    assert ev(DISK) == new
    ev("window.block = 'project'; __potato.state.project.name = '수정 중'; __potato.store.commit('이름')")
    check_zip(browser, page, path, new, '수정 중')
    assert not ev('__potato.state.saved')
    ev("window.block = 'thumb'")
    latest = stroke(page)
    assert ev('__potato.store.saveNow()')
    assert ev(DISK) == latest
    check_zip(browser, page, path, latest)
    page.reload()
    page.wait_for_function(READY + ' && __potato.state.project.canvases.length === 1')
    assert ev(PIXEL) == [17, 17, 17, 255]
    print('통과 · 재시도, 작업 정보 쓰기 실패, 미리보기 누락 허용, 다시 열기')
    downloads = []
    page.on('download', lambda item: downloads.append(item))
    ev("id => __potato.store.idb.del('blobs', id)", latest)
    ev("__potato.run('file.backup')")
    # 필수 파일이 없으면 멈추고 물어요. 취소하면 아무것도 받지 않아요
    page.wait_for_selector('.dlg >> text=없는 파일이 있어요')
    page.click('.dlg-foot >> text=취소')
    page.wait_for_selector('.toast.err:has-text("백업하지 못했어요")')
    assert not downloads
    # 반례: 파일 하나가 없다고 나머지 작업까지 못 옮기면 안 돼요. 사용자가 고르면 없는 것만 빼고 묶어요
    with page.expect_download() as dl:
        ev("__potato.run('file.backup')")
        page.wait_for_selector('.dlg >> text=없는 파일이 있어요')
        page.click('.dlg-foot >> text=빼고 백업')
    dl.value.save_as(path)
    with ZipFile(path) as z:
        assert z.testzip() is None and 'blobs/' + latest not in z.namelist()
        assert any(k.startswith('projects/') for k in z.namelist())
    page.wait_for_selector('.toast:has-text("없는 파일 1개는 빠졌어요")')
    page.context.close()
    print('통과 · 필수 파일이 없으면 멈추고 묻기, 취소하면 받지 않기, 고르면 없는 것만 빼고 백업')


def one_shot(browser):
    """자동 저장 전에 딱 한 번 실패해도 사용자가 오류를 보고 재시도할 수 있어야 한다."""
    page = start(browser)
    ev = page.evaluate
    blank(page)
    before = ev(DISK)
    ev("""() => {
      const db = __potato.store.idb, put = db.put;
      window.rejected = [];
      db.put = async (s,k,v) => {
        if (!rejected.length && s === 'blobs' && v.type === 'image/png') {
          rejected.push(k);
          throw new DOMException('1회 쓰기 실패', 'QuotaExceededError');
        }
        return put(s,k,v);
      };
    }""")
    newer = stroke(page)
    page.wait_for_function('!__potato.state.saved && __potato.state.saveErr')
    assert ev('rejected') == [newer] and ev(DISK) == before
    # 아무것도 누르지 않아도 잠시 뒤 스스로 다시 저장해요 (5초 뒤 첫 재시도)
    page.wait_for_function('__potato.state.saved && !__potato.state.saveErr', timeout=15000)
    assert ev(DISK) == newer
    page.reload()
    page.wait_for_function(READY + ' && __potato.state.project.canvases.length === 1')
    assert ev(PIXEL) == [17, 17, 17, 255]
    page.context.close()
    print('통과 · 1회 쓰기 실패를 자동 저장에 표시하고 메뉴에서 재저장')


def encode_and_race(browser):
    p = start(browser)
    ev = p.evaluate
    blank(p)
    old = ev(DISK)
    ev("""() => {
      const a = __potato, c = document.createElement('canvas'), encode = c.toBlob.bind(c);
      c.toBlob = cb => cb(null);
      const m = a.store.addMediaFast(c, '시험.png', {hidden: true});
      a.state.project.canvases[0].layers.at(-1).mediaId = m.id;
      a.store.commit('PNG 변환 실패');
      window.repair = () => { c.toBlob = encode; };
    }""")
    p.wait_for_function('__potato.state.saveErr')
    assert not ev('__potato.state.saved') and ev(DISK) == old
    ev('repair()')
    assert ev('__potato.store.saveNow()') and ev(DISK) == ev(ID)
    assert ev("""async () => {
      const a = __potato, db = a.store.idb, put = db.put;
      let release, signal;
      const gate = new Promise(r => release = r), started = new Promise(r => signal = r);
      db.put = async (s,k,v) => { if (s === 'projects') { signal(); await gate; } return put(s,k,v); };
      const earlier = a.store.saveNow(); await started;
      a.state.project.name = '더 최근의 편집'; a.store.commit('이름 바꾸기'); release();
      await earlier;
      return !a.state.saved && await a.store.saveNow() &&
        (await db.get('projects', a.state.project.id)).name === '더 최근의 편집';
    }""")
    # 반례: 저장하는 사이에 새 편집이 들어온 것은 '저장 실패'가 아니에요. 작업 바꾸기가 헛되이 막히지 않고 최신 내용이 저장돼요
    pid = ev('__potato.state.project.id')
    assert ev("""async () => {
      const a = __potato, db = a.store.idb, put = db.put; let n = 0;
      db.put = async (s,k,v) => { if (s === 'projects' && n++ === 0) { a.state.project.name = '바꾸는 도중의 편집'; a.store.commit('이름 바꾸기'); } return put(s,k,v); };
      try { await a.store.newProject('다른 작업'); } catch (e) { return 'throw: ' + e.message; } finally { db.put = put; }
      return a.state.project.name;
    }""") == '다른 작업'
    assert ev("id => __potato.store.idb.get('projects', id).then(p => p.name)", pid) == '바꾸는 도중의 편집'
    p.context.close()
    print('통과 · PNG 인코딩 실패 후 재시도, 저장 도중 새로 편집한 경우, 그 사이 작업 바꾸기')


with sync_playwright() as pw, TemporaryDirectory() as tmp:
    br = pw.chromium.launch(channel='chrome')
    try:
        exercise(br, Path(tmp) / 'backup.zip')
        one_shot(br)
        encode_and_race(br)
    finally:
        br.close()
