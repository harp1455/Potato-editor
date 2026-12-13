"""R2 연동 2·3단계: 일괄 처리 → R2 배포, 보류(실패·검수 대기), 프리셋, 원본 덮어쓰기와 백업·되돌리기, 공개 주소 확인,
바뀐 원본 찾기와 바뀐 것만 다시 배포, 목록 파일(매니페스트), 설치판의 키 보관 길. 가짜 R2(r2mock.py)로 시험해요."""
import importlib.util, io, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('r2mock', HERE / 'r2mock.py'); r2mock = importlib.util.module_from_spec(spec); spec.loader.exec_module(r2mock)
URL = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
READY = 'window.__potato && __potato.r2 && __potato.image && __potato.batch && __potato.store'


def pic(i, fmt='WEBP', size=(96, 128)):
    im = Image.new('RGB', size, (20 + i * 17 % 200, 60 + i * 31 % 150, 200 - i * 13 % 180)); b = io.BytesIO(); im.save(b, fmt, lossless=True) if fmt == 'WEBP' else im.save(b, fmt); return b.getvalue()


def check(c, what):
    if not c: raise AssertionError(what)
    print('  ok', what)


SETUP = """async ([url, ak, sk]) => { const v = __potato.r2.vault, p = v.saveProfile({ name: '시험', account: 'acc', bucket: 'assets', endpoint: url, publicUrl: url + '/pub' });
  await v.setSecret(p.id, ak, sk); v.setCurrent(p.id);
  const c = await v.clientOf(p.id), all = await c.listAll('DH/');
  const r = await __potato.r2.ui.importObjects(p.id, all, { client: c }); return [p.id, r.made.length]; }"""
FAKE_AI = """() => { const a = __potato; a.batch.AI.packs = async () => true;
  a.batch.AI.cz = async src => { const mask = document.createElement('canvas'); mask.width = src.width; mask.height = src.height;
    const n = (window.__czN = (window.__czN || 0) + 1), kind = window.__czPlan ? window.__czPlan(n) : 'hit';
    if (kind === 'boom') throw new Error('시험: 찾기 실패');
    if (kind === 'hit') { const g = mask.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(20, 30, 40, 40); }
    return { canvas: mask, found: kind === 'hit' ? 1600 : 0, missed: 0, spots: [] }; }; }"""


def new_page(br, m, errs, app=False):
    ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(15000)
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.route('https://**', lambda r: r.abort())
    if app:   # 설치판 흉내: 앱의 통신 길과 보안 저장소(가짜)를 끼워요
        page.add_init_script("""window.__vault = new Map(); window.__TAURI__ = { http: { fetch: (u, o) => fetch(u, o) }, core: { invoke: async (cmd, a) => {
          if (cmd === 'r2_secret_set') { window.__vault.set(a.id, a.value); return null; } if (cmd === 'r2_secret_get') return window.__vault.get(a.id) || null; if (cmd === 'r2_secret_del') { window.__vault.delete(a.id); return null; } throw new Error('no ' + cmd); } } };""")
    page.goto(URL); page.wait_for_function(READY); page.click('text="아니요"')
    return page


def batch_to_r2(page, review=False):
    page.keyboard.press('Alt+5'); page.wait_for_selector('.batch-room')
    f = page.evaluate("__potato.state.project.folders.find(f => f.name === 'DH' && !f.parent).id")
    page.evaluate("f => __potato.settings.set('batch', { from: f, cz: true, review: %s, out: 'r2' })" % ('true' if review else 'false'), f)
    page.wait_for_function("document.querySelector('select[data-k=out]')?.value === 'r2'")
    page.evaluate("__potato.run('batch.run')")


def main():
    m = r2mock.Mock(); errs = []
    for i in range(1, 9): m.put(f'DH/{i:02d}.webp', pic(i), 'image/webp', {'code': f'S{i:02d}'})
    m.put('DH/sub/a.png', pic(40, 'PNG'), 'image/png'); m.put('DH/note.txt', b'hello', 'text/plain')
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel='chrome'); page = new_page(br, m, errs)
        pid, n = page.evaluate(SETUP, [m.url, r2mock.AK, r2mock.SK]); check(n == 9, '시험 준비: DH의 그림 9장을 가져왔어요')
        page.evaluate(FAKE_AI)

        print('1. 일괄 처리 → R2로 배포 (실패는 보류, 못 찾은 그림은 원본 그대로)')
        # 03.webp는 실패, 05.webp는 흰칠할 곳 없음 (하위 폴더 그림이 먼저 돌아요)
        page.evaluate("() => { window.__czPlan = n => n === 4 ? 'boom' : n === 6 ? 'none' : 'hit'; }")
        batch_to_r2(page); page.wait_for_selector('.r2-dep'); page.wait_for_function("document.querySelector('.r2-dep [data-k=dst]')?.value === 'DH2'")
        check('처리본은 7장' in page.inner_text('[data-k=edn]') and '1장은 보류' in page.inner_text('[data-k=edn]'), '일괄 처리 결과가 배포 창으로 넘어와요')
        page.check('.r2-dep [data-k=manifest]'); page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows')
        s = page.inner_text('.r2-sum'); check('처리본 올리기 7' in s and '원본 복사 2' in s and '보류 1' in s, f'계획: 처리본 7, 복사 2(못 찾은 그림·다른 파일), 보류 1 ({s!r})')
        check('일괄 처리에서 실패' in page.get_attribute('.r2-rowi[data-state=hold]', 'title'), '실패한 그림은 까닭과 함께 보류돼요')
        check('원본 그대로' in page.get_attribute('.r2-rowi[data-key="DH/05.webp"]', 'title'), '흰칠할 곳을 못 찾은 그림은 따로 알려요')
        page.click('.r2-rowi[data-key="DH/01.webp"] [data-act=cmp]'); page.wait_for_selector('.r2-cmp-pane img >> nth=1'); check(page.locator('.r2-cmp-pane').count() == 2, '원본과 처리본을 나란히 봐요')
        page.click('.dlg:has(.r2-cmp) .dlg-foot .btn')
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        check('DH2/03.webp' not in m.objs and m.objs['DH2/05.webp']['body'] == m.objs['DH/05.webp']['body'], '실패한 그림은 원본 그대로 나가지 않고, 못 찾은 그림은 원본이 복사돼요')
        a = Image.open(io.BytesIO(m.objs['DH2/01.webp']['body'])).convert('RGB'); check(a.getpixel((40, 50)) == (255, 255, 255) and a.getpixel((5, 5)) != (255, 255, 255) and m.objs['DH2/01.webp']['meta'] == {'code': 'S01'}, '처리본에 흰칠이 들어가고 이름·붙은 정보는 그대로예요')
        check(not m.writes('DH/'), '원본 폴더는 그대로예요')
        check('모두 열려요' in page.inner_text('[data-k=pub]'), '공개 주소로 열리는지 확인해요')
        mf = json.loads(m.objs['DH2/pote-manifest.json']['body']); it = {x['path']: x for x in mf['items']}
        check(mf['schema'] == 'pote-r2-manifest' and mf['version'] == 1 and mf['prefix'] == 'DH2/' and mf['source']['prefix'] == 'DH/' and mf['count'] == 9 and it['01.webp']['processed'] and it['01.webp']['code'] == '01' and len(it['01.webp']['sha256']) == 64 and not it['05.webp']['processed'] and it['sub/a.png']['source']['key'] == 'DH/sub/a.png', '목록 파일(매니페스트)에 경로·코드·지문·원본이 적혀요')
        check(r2mock.SK not in json.dumps(mf) and r2mock.AK not in json.dumps(mf), '목록 파일에 키는 없어요')
        # 보류된 그림만 다시 처리 → 바뀐 것만 다시 배포
        page.click('[data-act=pickHeld]'); check(page.evaluate("[...__potato.r2.ui && document.querySelectorAll('.x')].length") == 0, '보류된 그림 고르기')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        page.evaluate("() => { window.__czPlan = null; }"); page.evaluate("() => { const b = { ...__potato.settings.get('batch'), from: 'picked' }; __potato.settings.set('batch', b); }")
        page.evaluate("__potato.run('batch.run')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'DH2'); page.select_option('.r2-dep [data-k=only]', 'changed')
        m.log.clear(); page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows'); s = page.inner_text('.r2-sum')
        check('처리본 올리기 1' in s and '원본 복사 0' in s and '건너뜀 9' in s, f'바뀐 것만: 다시 처리한 1장만 올려요 ({s!r})')
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        check([x[1] for x in m.log if x[0] in ('PUT', 'COPY') and not x[1].endswith('.json')] == ['DH2/03.webp'] and json.loads(m.objs['DH2/pote-manifest.json']['body'])['count'] == 10 and 'DH2/03.webp' in m.objs, '전체를 다시 올리지 않고 그 1장만 올렸어요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')

        print('2. 프리셋: 저장하고 돌리기 (검수 뒤 배포 / 처리 뒤 바로 배포)')
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'DH2'); page.select_option('.r2-dep [data-k=only]', 'changed')
        page.click('[data-act=savePreset]'); page.fill('.dlg[aria-label="지금 설정을 프리셋으로 저장"] input', 'DH 갱신'); page.keyboard.press('Enter')
        page.wait_for_function("(__potato.settings.get('r2Presets') || []).length === 1")
        p = page.evaluate("__potato.settings.get('r2Presets')[0]"); check(p['src'] == 'DH/' and p['dst'] == 'DH2/' and p['only'] == 'changed' and p['when'] == 'review' and p['mode'] == 'new' and 'ak' not in json.dumps(p), '프리셋에 원본·대상·방식이 담기고 기본은 검수 뒤 배포예요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        page.evaluate("() => { const L = __potato.settings.get('r2Presets'); __potato.settings.set('r2Presets', [{ ...L[0], when: 'auto' }]); }")   # 처리 뒤 바로 배포로
        m.put('DH/02.webp', pic(77), 'image/webp')   # R2에서 원본 하나가 바뀜
        page.evaluate("__potato.run('r2.status')"); page.wait_for_selector('[data-act=scan]'); page.click('[data-act=scan]'); page.wait_for_selector('.r2-rowi[data-st=changed]')
        check(page.get_attribute('.r2-rowi[data-st=changed]', 'data-key') == 'DH/02.webp' and '바뀐 것 1장' in page.inner_text('.r2-status[role=status]'), 'R2 현황이 바뀐 원본을 찾아요')
        gets = len([x for x in m.log if x[0] == 'GET' and x[1]]); page.click('[data-act=pullChanged]'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('바뀐 것 0장')")
        check(len([x for x in m.log if x[0] == 'GET' and x[1]]) - gets == 1, '바뀐 1장만 다시 받아요')
        mm = page.evaluate("__potato.state.project.media.filter(m => m.r2 && m.r2.k === 'DH/02.webp').map(m => [m.r2.et, !!m.r2.out, m.hidden || false])"); check(len(mm) == 1 and mm[0][0] == m.objs['DH/02.webp']['etag'] and mm[0][1], '새 원본으로 바꿔 끼우고 배포 기록은 이어져요')
        check('갱신 필요' in page.inner_text('.r2-rowi[data-key="DH/02.webp"]'), '원본이 바뀐 그림은 갱신 필요로 보여요')
        page.click('.dlg-foot .btn'); m.log.clear()
        page.evaluate("__potato.run('r2.presets')"); page.click('[data-act=runPreset]')
        page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')", timeout=30000)
        ups = [x[1] for x in m.log if x[0] in ('PUT', 'COPY') and not x[1].endswith('.json')]; check(sorted(ups) == ['DH2/02.webp', 'DH2/05.webp'], f'프리셋 한 번으로 일괄 처리 뒤 바로 배포하고, 바뀐 것(새 원본 1장, 이번에 흰칠이 들어간 1장)만 올려요 {ups}')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')

        print('3. 검수 대기 그림은 보류 → 확인 뒤 배포')
        page.evaluate("""() => { const a = __potato, P = a.state.project, id = P.media.find(m => m.r2 && m.r2.k === 'DH/04.webp').id; a.image.openMedias([id]); }""")
        page.wait_for_function("__potato.state.project.canvases.some(c => c.name === '04')")
        page.evaluate("() => { const c = __potato.state.project.canvases.find(c => c.name === '04'); c.layers[0].flipX = true; c.czr = { ok: false, hit: true }; __potato.store.commit('시험'); }")
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'DH2'); page.select_option('.r2-dep [data-k=only]', 'changed'); page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows')
        page.wait_for_selector('.r2-rowi[data-state=hold]'); page.wait_for_function("document.querySelector('[data-act=go]')?.textContent.includes('배포 시작 (0개)') && (document.querySelector('.r2-rowi[data-state=hold]')?.title || '').includes('검수 대기')")
        check('검수 대기' in page.get_attribute('.r2-rowi[data-state=hold]', 'title') and '배포 시작 (0개)' in page.inner_text('[data-act=go]'), '자동 흰칠을 확인하지 않은 그림판은 배포가 막혀요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        page.evaluate("() => { const c = __potato.state.project.canvases.find(c => c.name === '04'); c.czr = { ok: true, hit: true }; __potato.store.commit('확인'); }")

        print('4. 원본 덮어쓰기: 미리 보기·확인·백업, 그사이 바뀐 원본, 되돌리기')
        before = m.objs['DH/04.webp']['body']
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.select_option('.r2-dep [data-k=mode]', 'over')
        check(page.locator('.r2-dep [data-k=dst]').count() == 0 and page.is_checked('.r2-dep [data-k=backup]'), '덮어쓰기에서는 대상 폴더가 없고 백업이 켜져 있어요')
        page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows'); s = page.inner_text('.r2-sum'); check('처리본 올리기 1' in s and '덮어쓰기 1' in s and '원본 복사' not in s, f'덮어쓰기는 고친 그림만 ({s!r})')
        m.log.clear(); page.click('[data-act="go"]'); page.wait_for_selector('.dlg:has-text("R2 파일 덮어쓰기")'); check(not m.writes(''), '확인 전에는 쓰지 않아요')
        m.stale['DH/04.webp'] = dict(m.objs['DH/04.webp'])   # 공개 주소는 한동안 옛 그림을 보여 줘요 (CDN)
        page.evaluate("() => { window.__poteR2PubFetch = (u, o) => fetch(u, o); }")
        page.click('.dlg:has-text("R2 파일 덮어쓰기") .btn.danger'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        bk = [k for k in m.objs if k.startswith('_pote_backup/')]; check(len(bk) == 1 and bk[0].endswith('/DH/04.webp') and m.objs[bk[0]]['body'] == before, '덮어쓰기 전에 원본을 백업 폴더에 복사해요')
        check(m.objs['DH/04.webp']['body'] != before and [x[1] for x in m.log if x[0] == 'PUT'] == ['DH/04.webp'], '같은 이름(주소)으로 처리본이 올라가요')
        check('옛 그림이 보여요' in page.inner_text('[data-k=pub]'), '올리기는 됐지만 공개 주소에 옛 그림이 남은 것을 따로 알려요')
        m.stale.clear(); page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        # 그사이 누가 R2의 원본을 바꿨으면 덮어쓰지 않아요
        page.evaluate("""() => { const a = __potato, P = a.state.project, id = P.media.find(m => m.r2 && m.r2.k === 'DH/06.webp').id; a.image.openMedias([id]); }"""); page.wait_for_function("__potato.state.project.canvases.some(c => c.name === '06')")
        page.evaluate("() => { const c = __potato.state.project.canvases.find(c => c.name === '06'); c.layers[0].flipY = true; __potato.store.commit('시험'); }")
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.select_option('.r2-dep [data-k=mode]', 'over'); page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows')
        s = page.inner_text('.r2-sum'); check('처리본 올리기 2' in s, '한 번 덮어쓴 그림도 다시 덮어쓸 수 있어요 (내가 올린 것은 그대로로 봐요)')
        m.put('DH/06.webp', pic(88), 'image/webp'); changed = m.objs['DH/06.webp']['body']   # 계획을 본 뒤 올리기 직전에 바뀜
        page.click('[data-act="go"]'); page.click('.dlg:has-text("R2 파일 덮어쓰기") .btn.danger'); page.wait_for_function("document.querySelector('[data-act=go]')?.textContent.includes('실패한 1개만')")
        check(m.objs['DH/06.webp']['body'] == changed and '바뀌었어요' in page.get_attribute('.r2-rowi[data-state=fail]', 'title'), '그사이 바뀐 원본은 덮어쓰지 않고 알려요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        # 백업 되돌리기
        page.evaluate("__potato.run('r2.status')"); page.click('[data-act=restore]'); page.wait_for_selector('[data-k=stamp]')
        page.select_option('[data-k=stamp]', index=page.locator('[data-k=stamp] option').count() - 1)   # 맨 처음 백업
        page.click('.dlg:has([data-k=stamp]) .btn.primary'); page.wait_for_selector('.dlg:has-text("백업 때 모습으로") .btn.danger'); page.click('.dlg:has-text("백업 때 모습으로") .btn.danger')
        page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('제자리로 되돌렸어요'))")
        check(m.objs['DH/04.webp']['body'] == before, '백업을 제자리로 되돌려요')
        page.click('.dlg-foot .btn')


        print('4-1. 확장자 없이 올리기')
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'NX'); page.check('.r2-dep [data-k=noExt]'); page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows')
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        nx = m.keys('NX/'); check('NX/01' in nx and 'NX/sub/a' in nx and 'NX/note.txt' in nx and not any(k.endswith(('.webp', '.png')) for k in nx), f'그림은 확장자 없이, 다른 파일은 그대로 올라가요 {nx[:4]}')
        check(m.objs['NX/01']['type'] == 'image/webp' and m.objs['NX/04']['type'] == 'image/webp' and m.objs['NX/sub/a']['type'] == 'image/png' and m.objs['NX/04']['body'][:4] == b'RIFF', '확장자가 없어도 파일 종류는 그림으로 붙어요 (복사본·처리본 모두)')
        ct = page.inner_text('[data-k=check]'); check('1개가 없어요' in ct and ct.rstrip().endswith('06.webp') and 'NX/06' not in nx and '모두 열려요' in page.inner_text('[data-k=pub]'), f'맞춰 보기와 공개 주소 확인도 바뀐 이름으로 해요 (그사이 바뀌어 보류한 06만 빠져요) {ct}')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.fill('.r2-dep [data-k=dst]', 'NX'); page.select_option('.r2-dep [data-k=only]', 'changed'); page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows')
        check('배포 시작 (0개)' in page.inner_text('[data-act=go]'), '바뀐 것만: 확장자 없이 올린 폴더도 그대로면 건너뛰어요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached'); page.evaluate("() => __potato.settings.set('r2DeployOpt', {})")

        print('4-2. 확장자 없는 파일도 그림이면 알아보고 가져와요')
        m.put('NE/a', pic(50), 'application/octet-stream'); m.put('NE/b', pic(51, 'PNG'), 'image/png'); m.put('NE/README', b'hello, this is not a picture', 'text/plain'); m.put('NE/sub/c', pic(52), 'image/webp')
        page.evaluate("__potato.run('r2.open')"); page.wait_for_selector('.r2-ex')
        page.click('.r2-tree .r2-tn:text-is("NE")'); page.wait_for_function("document.querySelectorAll('.r2-item[data-key]').length === 3")
        check('other' not in page.get_attribute('.r2-item[data-key="NE/a"]', 'class') and 'other' not in page.get_attribute('.r2-item[data-key="NE/b"]', 'class') and 'other' in page.get_attribute('.r2-item[data-key="NE/README"]', 'class'), '탐색기: 확장자 없는 그림은 그림으로, 글 파일은 그림이 아닌 파일로 보여요')
        check('WEBP' in page.get_attribute('.r2-item[data-key="NE/a"]', 'title') and 'PNG' in page.get_attribute('.r2-item[data-key="NE/b"]', 'title'), '파일 종류 정보가 틀려도 내용으로 형식을 알아봐요')
        page.keyboard.press('Escape'); page.wait_for_selector('.r2-ex', state='detached')
        got = page.evaluate("""async pid => { const a = __potato, c = await a.r2.vault.clientOf(pid), all = await c.probe(await c.listAll('NE/'));
          const r = await a.r2.ui.importObjects(pid, all, { client: c });
          return { pics: all.map(o => [o.key, o.pic]), made: r.made.map(x => [x.r2.k, x.r2.x, x.type || '']), failed: r.failed }; }""", pid)
        check(sorted(k for k, *_ in got['made']) == ['NE/a', 'NE/b', 'NE/sub/c'] and not got['failed'] and dict((k, x) for k, x, _ in got['made']) == {'NE/a': 'webp', 'NE/b': 'png', 'NE/sub/c': 'webp'}, f"폴더째 가져오기: 그림 3장만 들어와요 {got['made']}")
        peeks = len([x for x in m.log if x[0] == 'PEEK']); page.evaluate("async pid => { const c = await __potato.r2.vault.clientOf(pid); await c.probe(await c.listAll('NE/')); }", pid)
        check(len([x for x in m.log if x[0] == 'PEEK']) == peeks, '한 번 알아본 파일은 다시 묻지 않아요')
        page.evaluate("""() => { const a = __potato, P = a.state.project, id = P.media.find(m => m.r2 && m.r2.k === 'NE/a').id; a.image.openMedias([id]); }"""); page.wait_for_function("__potato.state.project.canvases.some(c => c.name === 'a')")
        page.evaluate("() => { const c = __potato.state.project.canvases.find(c => c.name === 'a'); c.layers[0].flipY = true; __potato.store.commit('시험'); }")
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.select_option('.r2-dep [data-k=src]', 'NE/') if page.locator('.r2-dep select[data-k=src]').count() else page.fill('.r2-dep [data-k=src]', 'NE'); page.fill('.r2-dep [data-k=dst]', 'NE2'); page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows')
        page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        ne = m.keys('NE2/'); check([k for k in ne if not k.endswith('.json')] == ['NE2/README', 'NE2/a', 'NE2/b', 'NE2/sub/c'], f'다시 배포해도 확장자 없는 이름 그대로예요 {ne}')
        check(m.objs['NE2/a']['type'] == 'image/webp' and m.objs['NE2/a']['body'][:4] == b'RIFF' and m.objs['NE2/a']['body'] != m.objs['NE/a']['body'] and m.objs['NE2/b']['body'] == m.objs['NE/b']['body'], '고친 그림은 같은 형식으로, 파일 종류는 그림으로 바로잡아 올려요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached'); page.evaluate("() => __potato.settings.set('r2DeployOpt', {})")

        check(not errs, f'화면 오류 없음 {errs[:3]}'); page.context.close()

        print('5. 설치판 길: 키는 보안 저장소로, 통신은 앱의 길로')
        page = new_page(br, m, errs, app=True)
        page.evaluate("__potato.run('r2.settings')"); page.wait_for_selector('.r2-set')
        check('보안 저장소' in page.inner_text('.r2-note'), '설치판에서는 보안 저장소에 넣는다고 알려요')
        for k, v in dict(name='앱 연결', account='acc', bucket='assets', endpoint=m.url, ak=r2mock.AK, sk=r2mock.SK).items(): page.fill(f'.r2-set [data-k="{k}"]', v)
        page.click('.r2-set [data-act="save"]'); page.wait_for_function("document.querySelector('.r2-status')?.textContent.includes('보안 저장소에 넣었어요')")
        v = page.evaluate("[...window.__vault.values()]"); check(len(v) == 1 and json.loads(v[0]) == {'ak': r2mock.AK, 'sk': r2mock.SK}, '키가 보안 저장소 명령으로 넘어가요')
        stored = page.evaluate("JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])))"); check(r2mock.SK not in stored and r2mock.AK not in stored, '설정에는 키가 없어요')
        page.click('.r2-set [data-act="test"]'); page.wait_for_selector('.r2-status.ok'); check(True, '저장해 둔 키로 연결 시험이 통과해요')
        page.click('.r2-set [data-act="del"]'); page.click('.dlg:has-text("R2 연결 지우기") .btn.danger'); page.wait_for_function("window.__vault.size === 0"); check(True, '연결을 지우면 보안 저장소의 키도 지워요')
        check(not errs, f'화면 오류 없음 {errs[:3]}')
        br.close()
    m.close(); print('R2 2·3단계 시험 통과')


if __name__ == '__main__':
    try: main()
    except Exception as e: print('실패:', e); sys.exit(1)
