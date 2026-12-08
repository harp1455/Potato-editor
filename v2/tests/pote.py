# 포테 스튜디오 0단계 시험:  node build.mjs && python3 -I tests/pote.py
# - 이름이 포테 스튜디오로 보여요
# - 저장 공간이 알파(potato2)와 따로예요 (pote)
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
    page.wait_for_selector('.dlg >> text=만19세 이상 성인입니까'); page.keyboard.press('Escape')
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

    assert P(page, "__potato.cmds().some(c => /알파|8\\.x/.test(c.title || ''))") is False   # 예전 판을 가리키는 메뉴는 없어요
    assert not errs, errs
    br.close()
print('통과')
