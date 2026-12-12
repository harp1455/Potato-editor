"""모델 출력만 고정하고 실제 확인 창·탭·내보내기 경로를 시험한다."""
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = (Path(__file__).resolve().parents[2] / 'dist/v2/index.html').as_uri()
READY = 'window.__potato && __potato.batch && __potato.ai?.aiHooks?.czr && __potato.image && __potato.store'
LOAD = """async () => {
  const a = __potato, c = document.createElement('canvas');
  c.width = c.height = 240;
  c.getContext('2d').fillRect(0,0,240,240);
  const jpg = await new Promise(r => c.toBlob(r, 'image/jpeg'));
  const files = [0,1,2,3].map(i => new File([jpg], 'test' + i + '.jpg', {type:'image/jpeg'}));
  await a.image.importFiles(files, {lib:true});
  a.batch.AI.packs = async () => true;
  let i = 0;
  a.batch.AI.cz = async src => {
    const k = i++ % 4, mask = document.createElement('canvas');
    mask.width = src.width; mask.height = src.height;
    if (k < 2) mask.getContext('2d').fillRect(40,40,45,45);
    return {canvas: mask, found: k < 2 ? 2025 : 0, missed: [0,1,2,0][k]};
  };
}"""
IDLE = """n => {
  const t = document.querySelector('.czr-info')?.textContent;
  return t?.startsWith(n + ' /') && !t.includes('불러오는');
}"""


def start(browser, mode):
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
    page = ctx.new_page()
    page.set_default_timeout(12000)
    page.route('https://**', lambda route: route.abort())
    page.goto(URL)
    page.wait_for_function(READY)
    page.click('text="아니요"')
    page.evaluate(LOAD)
    page.keyboard.press('Alt+5')
    page.wait_for_selector('.batch-room')
    page.click('label:has-text("자동 흰칠")')
    page.select_option('select[data-k="out"]', 'bin')
    if mode == 'off':
        page.click('label:has-text("저장하기 전에 한 장씩 확인하기")')
    else:
        page.select_option('select[data-k="revIn"]', mode)
    if mode == 'tabs':
        page.evaluate("""async () => {
          const p = __potato.packs;
          const keys = ['czWasm', 'czM_deep', 'czM_deepn', 'czM_segN', 'czM_samE', 'czM_samD'];
          for (const f of p.filesOf(keys))
            await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)]));
        }""")
    page.evaluate("__potato.run('batch.run')")
    return page


def dialog(br):
    p = start(br, 'dlg')
    p.wait_for_function(IDLE, arg=1)
    tags = p.locator('.czr-tag')
    actual = tags.all_inner_texts()
    assert actual == ['가림', '일부 미처리 1곳', '윤곽 실패 2곳', '못 찾음'], actual
    assert '미처리 2장' in p.locator('.czr-info').inner_text()
    p.click('.czr-nav >> text=다음 미처리')
    p.wait_for_function(IDLE, arg=2)
    p.click('.czr-bar >> text=모두 지우기')
    p.click('.czr-nav >> text=다음 그림')
    p.wait_for_function(IDLE, arg=3)
    assert tags.nth(1).inner_text() == '일부 미처리 1곳'
    p.click('.czr-bar label:has-text("저장하지 않기")')
    assert '미처리 1장' in p.locator('.czr-info').inner_text()
    p.click('.czr-dlg .dlg-foot >> text=확인하고 저장')
    p.wait_for_selector('.dlg >> text=흰칠 미처리 확인')
    p.click('.dlg-foot >> text=취소')
    assert p.evaluate('__potato.state.project.media.length') == 4
    p.click('.czr-nav >> text=다음 미처리')
    p.wait_for_function(IDLE, arg=2)
    p.click('.czr-bar label:has-text("직접 확인함")')
    assert tags.nth(1).inner_text() == '확인 끝'
    p.click('.czr-bar >> text=처음대로')
    p.wait_for_function("document.querySelectorAll('.czr-tag')[1].textContent === '일부 미처리 1곳'")
    p.click('.czr-bar label:has-text("직접 확인함")')
    p.click('.czr-dlg .dlg-foot >> text=확인하고 저장')
    p.wait_for_function('__potato.state.project.media.length === 7')
    p.context.close()
    print('통과 · 전체, 일부, 윤곽 실패, 미탐지 구분과 수정·건너뛰기·확인·저장')


def tabs(br):
    p = start(br, 'tabs')
    p.wait_for_function("__potato.ai.jobs.some(j => j.key === 'czTabs' && j.state === 'done')")
    assert p.evaluate('__potato.state.project.canvases.map(c => c.czr.missed || 0)') == [0,1,2,0]
    assert p.locator('.tab-cz').all_inner_texts() == ['•','!','!','!']
    p.click('.czr-strip >> text=미처리 2개')
    assert '일부 미처리 1곳' in p.locator('.czr-strip').inner_text()
    assert p.evaluate('__potato.store.saveNow()')
    p.reload()
    p.wait_for_function(READY)
    p.wait_for_selector('.czr-strip')
    assert '일부 미처리 1곳' in p.locator('.czr-strip').inner_text()
    p.evaluate('void __potato.ai.aiHooks.czr.askExport(__potato.state.project.canvases)')
    p.wait_for_selector('.dlg >> text=미처리 2개')
    p.click('.dlg-foot >> text=취소')
    p.keyboard.press('Enter')
    p.wait_for_function('__potato.state.project.canvases[1].czr.ok')
    p.wait_for_selector('.czr-strip >> text=미처리 1개')
    # 반례: 흰칠을 지워도 '윤곽을 못 딴 곳' 표시는 남아요 (지웠다고 문제가 없어진 게 아니라서)
    p.evaluate("(() => { const c = __potato.state.project.canvases[1]; c.czr = { ...c.czr, ok: false }; __potato.image.showCanvas(c.id); __potato.store.commit('시험'); })()")
    p.evaluate("__potato.run('ai.censorClear')")
    assert p.evaluate('__potato.state.project.canvases[1].czr') == {'ok': False, 'hit': False, 'missed': 1}, p.evaluate('__potato.state.project.canvases[1].czr')
    p.context.close()
    print('통과 · 탭별 상태, 다시 열기, 내보내기 경고, 확인 완료')


def without_review(br):
    p = start(br, 'off')
    p.wait_for_selector('.dlg >> text=흰칠 미처리 확인')
    p.click('.dlg-foot >> text=취소')
    p.wait_for_selector('.batch-go .btn.primary')
    assert p.evaluate('__potato.state.project.media.length') == 4
    # 반례: '그래도 저장'을 고르면 예전처럼 끝까지 저장돼요 (자동으로 돌리던 사람의 길을 막지 않아요)
    p.evaluate("__potato.run('batch.run')")
    p.wait_for_selector('.dlg >> text=흰칠 미처리 확인')
    p.click('.dlg-foot >> text=그래도 저장')
    p.wait_for_function('__potato.state.project.media.length === 8')
    p.context.close()
    print('통과 · 검토를 꺼도 미처리가 있을 때 내보내기 전 취소 가능, 그래도 저장하면 끝까지')


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    try:
        dialog(browser)
        tabs(browser)
        without_review(browser)
    finally:
        browser.close()
