# 포테 스튜디오 0단계 시험:  node build.mjs && python3 -I tests/pote.py
# - 이름이 포테 스튜디오로 보여요
# - 저장 공간이 알파(potato2)와 따로예요 (pote)
# - 알파 작업 가져오기: 같은 브라우저의 알파 저장 공간에서 작업과 그림을 그대로 옮겨요. 이미 있으면 다시 넣지 않아요
import os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js: page.evaluate(js)

SEED = """async () => {
  const blob = await new Promise(r => { const c = document.createElement('canvas'); c.width = 4; c.height = 4; c.getContext('2d').fillRect(0, 0, 4, 4); c.toBlob(r, 'image/png'); });
  await new Promise((res, rej) => {
    const r = indexedDB.open('potato2', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('projects'); r.result.createObjectStore('blobs'); };
    r.onsuccess = () => { const d = r.result, t = d.transaction(['projects', 'blobs'], 'readwrite');
      t.objectStore('projects').put({ id: 'palpha1', name: '알파 작업', at: Date.now(), media: [{ id: 'malpha1', name: '알파 그림.png', w: 4, h: 4, size: blob.size }], canvases: [], pages: [], sequences: [], characters: [], videos: [], fonts: [] }, 'palpha1');
      t.objectStore('blobs').put(blob, 'malpha1');
      t.oncomplete = () => { d.close(); res(); }; t.onerror = () => rej(t.error); };
    r.onerror = () => rej(r.error);
  });
  localStorage.setItem('potato2.settings', JSON.stringify({ theme: 'light' }));
}"""

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 860}).new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE)
    page.wait_for_selector('.dlg >> text=성인 확인'); page.keyboard.press('Escape')
    page.wait_for_function("window.__potato && __potato.state.project")
    assert page.title().endswith('포테 스튜디오'), page.title()
    assert '포테 스튜디오' in page.get_attribute('.brand', 'title')

    # 알파가 남긴 저장 공간이 있어도 설정은 섞이지 않아요
    P(page, SEED)
    page.reload(); page.wait_for_function("window.__potato && __potato.state.project")
    assert P(page, "__potato.settings.get('theme')") == 'dark'
    P(page, "__potato.state.saved || __potato.run('file.save')")
    dbs = P(page, "indexedDB.databases().then(a => a.map(d => d.name).sort())")
    assert 'pote' in dbs and 'potato2' in dbs, dbs
    assert P(page, "Object.keys(localStorage).filter(k => k.startsWith('potato2')).length") == 1   # 알파 설정은 그대로, 새 값은 pote.로

    # 알파 작업 가져오기: 작업이 새로 들어오고 그림도 함께 와요
    P(page, "__potato.run('file.importAlpha')")
    page.wait_for_selector('.toast >> text=작업 1개를 들여왔어요')
    page.wait_for_function("__potato.state.project.id === 'palpha1'")
    assert P(page, "__potato.state.project.name") == '알파 작업'
    got = P(page, """new Promise(res => { const r = indexedDB.open('pote'); r.onsuccess = () => { const q = r.result.transaction('blobs').objectStore('blobs').get('malpha1'); q.onsuccess = () => { res(q.result ? q.result.size : 0); r.result.close(); }; }; })""")
    assert got > 0, got
    # 두 번째에는 이미 있으니 묻고, 건너뛰면 그대로
    P(page, "__potato.run('file.importAlpha')")
    page.click('.dlg-foot >> text=건너뛰기'); page.wait_for_selector('.toast >> text=이미 있는 1개는 그대로')

    # 알파 저장 공간이 없는 곳(설치판)에서는 백업 파일로 옮기는 길을 알려 줘요
    P(page, "indexedDB.deleteDatabase('potato2')")
    page.reload(); page.wait_for_function("window.__potato && __potato.state.project")
    P(page, "__potato.run('file.importAlpha')")
    page.wait_for_selector(".dlg >> text=모든 작업 백업")
    assert 'potato2' not in P(page, "indexedDB.databases().then(a => a.map(d => d.name))")   # 없던 알파 저장 공간을 만들지 않아요
    page.keyboard.press('Escape')
    assert not errs, errs
    br.close()
print('통과')
