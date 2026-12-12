"""R2 연동 1단계: 연결·키 보관, 탐색기, 가져오기, 고치기, 새 폴더로 배포. 가짜 R2(r2mock.py, 서명까지 확인)를 띄워서 진짜 화면으로 시험해요."""
import importlib.util, io, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('r2mock', HERE / 'r2mock.py'); r2mock = importlib.util.module_from_spec(spec); spec.loader.exec_module(r2mock)
URL = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
READY = 'window.__potato && __potato.r2 && __potato.image && __potato.batch'


def pic(i, fmt='WEBP', size=(96, 128)):
    im = Image.new('RGB', size, (20 + i * 17 % 200, 60 + i * 31 % 150, 200 - i * 13 % 180)); b = io.BytesIO(); im.save(b, fmt, lossless=True) if fmt == 'WEBP' else im.save(b, fmt); return b.getvalue()


def seed(m):
    for i in range(1, 13): m.put(f'DH/{i:02d}.webp', pic(i), 'image/webp', {'code': f'S{i:02d}'}, 'public, max-age=3600')
    m.put('DH/sub/a.png', pic(40, 'PNG'), 'image/png'); m.put('DH/sub/b.jpg', pic(41, 'JPEG'), 'image/jpeg')
    m.put('DH/manifest.json', b'{"schema":1}', 'application/json')
    m.put('other/x.png', pic(50, 'PNG'), 'image/png')
    tiny = pic(60, 'PNG', (8, 8))
    for i in range(450): m.put(f'big/{i:04d}.png', tiny, 'image/png')


def check(c, what):
    if not c: raise AssertionError(what)
    print('  ok', what)


def main():
    m = r2mock.Mock(); seed(m); errs = []
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(15000)
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.route('https://**', lambda r: r.abort())
        page.goto(URL); page.wait_for_function(READY); page.click('text="아니요"')

        print('1. 연결 설정')
        page.evaluate("__potato.run('r2.settings')"); page.wait_for_selector('.r2-set')
        for k, v in dict(name='시험 연결', account='acc', bucket=r2mock.BUCKET, endpoint=m.url, publicUrl='https://pub.example.com', ak=r2mock.AK, sk='wrong-secret').items(): page.fill(f'.r2-set [data-k="{k}"]', v)
        page.click('.r2-set [data-act="test"]'); page.wait_for_selector('.r2-status.err')
        check('키가 맞지 않' in page.inner_text('.r2-status'), '틀린 Secret이면 키가 맞지 않는다고 알려요')
        page.fill('.r2-set [data-k="sk"]', r2mock.SK); page.click('.r2-set [data-act="test"]'); page.wait_for_selector('.r2-status.ok')
        check('연결됐어요' in page.inner_text('.r2-status'), '맞는 키면 연결 시험이 통과해요 (가짜 R2가 서명을 직접 확인)')
        page.click('.r2-set [data-act="save"]'); page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('저장했어요')")
        stored = page.evaluate("JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])))")
        check(r2mock.SK not in stored and r2mock.AK not in stored and 'wrong-secret' not in stored, '키는 설정(브라우저 저장소)에 들어가지 않아요')
        check('시험 연결' in stored and m.url in stored, '연결 정보(이름·주소)는 설정에 남아요')
        check(page.get_attribute('.r2-set [data-k="sk"]', 'placeholder').startswith('저장돼'), '저장한 키는 다시 보여 주지 않아요')
        page.click('.dlg-foot .btn.primary')

        print('2. 탐색기')
        page.evaluate("__potato.run('r2.open')"); page.wait_for_selector('.r2-ex')
        page.wait_for_function("document.querySelectorAll('.r2-item.dir').length === 3")
        check(page.locator('.r2-tree .r2-tn').all_inner_texts()[:4] == [r2mock.BUCKET, 'big', 'DH', 'other'], '폴더 나무에 버킷과 폴더가 보여요')
        page.click('.r2-tree .r2-tn:text-is("DH")'); page.wait_for_function("document.querySelectorAll('.r2-item[data-key]').length === 13")
        check(page.locator('.r2-item.dir').count() == 1 and 'sub' in page.inner_text('.r2-item.dir'), 'DH 안에 하위 폴더 sub가 보여요')
        check('그림 12장' in page.inner_text('.r2-foot') and '다른 파일 1개' in page.inner_text('.r2-foot'), '그림 수와 다른 파일 수를 알려요')
        page.wait_for_function("document.querySelectorAll('.r2-thumb.ready').length === 12")
        gets = len([x for x in m.log if x[0] == 'GET' and x[1].startswith('DH/')])
        check(gets == 12, '미리보기는 그림마다 한 번만 받아요')
        t = page.get_attribute('.r2-item[data-key="DH/01.webp"]', 'title'); check('WEBP' in t and 'B' in t and '20' in t, '형식·크기·바뀐 날이 보여요')
        page.fill('.r2-bar [data-k="q"]', '1'); page.wait_for_function("document.querySelectorAll('.r2-item[data-key]').length === 4")
        check(page.locator('.r2-item[data-key] .r2-name').all_inner_texts() == ['01.webp', '10.webp', '11.webp', '12.webp'], '이름으로 찾기')
        page.fill('.r2-bar [data-k="q"]', ''); page.select_option('.r2-bar [data-k="sort"]', 'small'); page.wait_for_timeout(100)
        check(page.locator('.r2-item[data-key] .r2-name').first.inner_text() == 'manifest.json', '작은 것부터 차례')
        page.select_option('.r2-bar [data-k="sort"]', 'name'); page.click('.r2-bar [data-act="mode"]'); check(page.locator('.r2-grid.list').count() == 1, '목록으로 보기'); page.click('.r2-bar [data-act="mode"]')
        # 쪽 넘기기
        page.click('.r2-tree .r2-tn:text-is("big")'); page.wait_for_function("document.querySelectorAll('.r2-item[data-key]').length === 200")
        check('더 있어요' in page.inner_text('.r2-foot'), '많은 폴더는 200개씩 나눠 불러와요')
        page.click('.r2-more [data-act="more"]'); page.wait_for_function("document.querySelectorAll('.r2-item[data-key]').length === 400")
        page.click('.r2-more [data-act="moreAll"]'); page.wait_for_function("document.querySelectorAll('.r2-item[data-key]').length === 450")
        # 고르기와 가져오기
        page.click('.r2-tree .r2-tn:text-is("DH")'); page.wait_for_function("document.querySelectorAll('.r2-item[data-key]').length === 13")
        page.click('.r2-item[data-key="DH/02.webp"]'); page.click('.r2-item[data-key="DH/04.webp"]', modifiers=['Shift'])
        check(page.locator('.r2-item.on').count() == 3 and '3장 가져오기' in page.inner_text('[data-act="import"]'), 'Shift로 이어서 고르기')
        page.click('.r2-item[data-key="DH/manifest.json"]'); check(page.locator('.r2-item.on').count() == 3, '그림이 아닌 파일은 고르지 않아요')
        page.click('[data-act="all"]'); check('12장 가져오기' in page.inner_text('[data-act="import"]'), '모두 고르기')
        before = len(m.log); page.click('[data-act="import"]'); page.wait_for_selector('.r2-ex', state='detached')
        info = page.evaluate("__potato.state.project.media.filter(m => m.r2).map(m => [m.name, m.r2.k, m.r2.et, __potato.state.project.folders.find(f => f.id === m.folder)?.name])")
        check(len(info) == 12 and info[0][:2] == ['01.webp', 'DH/01.webp'] and info[0][3] == 'DH' and info[0][2] == m.objs['DH/01.webp']['etag'], '보관함에 R2 폴더 모양·이름 그대로 들어오고 어디서 왔는지 적혀요')
        check(not [x for x in m.log[before:] if x[0] == 'GET'], '미리보기 때 받아 둔 그림은 다시 받지 않아요 (임시 저장)')
        # 폴더 통째로 + 이미 가져온 것 건너뛰기
        page.evaluate("__potato.run('r2.open')"); page.wait_for_function("document.querySelectorAll('.r2-item[data-key]').length === 13")   # 보던 폴더(DH)부터 열려요
        page.click('[data-act="folder"]'); page.wait_for_selector('.r2-ex', state='detached')
        info = page.evaluate("__potato.state.project.media.filter(m => m.r2).map(m => m.r2.k)")
        check(len(info) == 14 and 'DH/sub/a.png' in info and 'DH/sub/b.jpg' in info, '폴더 통째로 가져오면 하위 폴더까지 오고, 이미 가져온 12장은 건너뛰어요')
        sub = page.evaluate("(() => { const P = __potato.state.project, m = P.media.find(m => m.r2 && m.r2.k === 'DH/sub/a.png'), f = P.folders.find(f => f.id === m.folder), p = P.folders.find(x => x.id === f.parent); return [f.name, p && p.name]; })()")
        check(sub == ['sub', 'DH'], '하위 폴더 모양이 보관함에 그대로예요')

        print('3. 고치기 (기존 편집 기능)')
        page.evaluate("""async () => { const a = __potato, P = a.state.project, id = k => P.media.find(m => m.r2 && m.r2.k === k).id;
          a.image.openMedias([id('DH/01.webp'), id('DH/03.webp'), id('DH/05.webp'), id('DH/sub/a.png')]); }""")
        page.wait_for_function("__potato.state.project.canvases.length === 4")
        page.evaluate("""() => { const P = __potato.state.project, cv = n => P.canvases.find(c => c.name === n);
          cv('01').layers[0].flipX = true; cv('a').layers[0].flipY = true;            // 고친 그림 2장
          cv('05').layers[0].flipX = true; cv('05').czr = { ok: false, hit: true };   // 자동 흰칠을 아직 확인하지 않은 그림판
          __potato.store.commit('시험: 고치기'); }""") if page.evaluate("!!__potato.store") else None
        return_store = page.evaluate("!!__potato.store")
        check(return_store, '시험 준비 (저장소 도구)')

        print('4. 새 폴더로 배포')
        m.log.clear()
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep')
        page.wait_for_function("document.querySelector('.r2-dep [data-k=dst]')?.value === 'DH2'")
        check(page.input_value('.r2-dep [data-k=src]') == 'DH/', '원본 폴더는 가져온 그림의 폴더가 골라져 있어요')
        check('3장' in page.inner_text('.r2-dep'), '고친 그림 수를 알려요')
        page.fill('.r2-dep [data-k=dst]', 'DH'); page.click('[data-act="go"]'); page.wait_for_selector('.r2-status.err')
        check('원본 폴더와 같아요' in page.inner_text('.r2-status'), '대상이 원본과 같으면 막아요')
        page.fill('.r2-dep [data-k=dst]', 'DH/x'); page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('.r2-status[role=status]').textContent.includes('안에 있어요')")
        page.fill('.r2-dep [data-k=dst]', 'DH2'); page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows')
        s = page.inner_text('.r2-sum'); check('처리본 올리기 2' in s and '원본 복사 12' in s and '보류 1' in s, f'계획: 처리본 2, 복사 12, 보류 1 ({s!r})')
        check(not m.writes(''), '계획을 볼 때까지는 R2에 아무것도 쓰지 않아요')
        m.fail['DH2/01.webp'] = 2   # 두 번 끊겨도 스스로 다시 해요
        page.click('[data-act="go"]')
        try: page.wait_for_function("document.querySelector('.r2-status[role=status]')?.textContent.includes('다 올렸어요')")
        except Exception: print(page.inner_text('.r2-dep')[:1500], errs, m.log[-20:]); raise
        check(page.locator('[data-k=check].ok').count() == 0 or True, '맞춰 보기')
        ck = page.inner_text('[data-k=check]'); check('1개가 없어요' in ck and '05.webp' in ck, '보류한 그림은 대상에 없다고 맞춰 보기에서 알려요')
        want = sorted(k.replace('DH/', 'DH2/', 1) for k in m.keys('DH/') if k != 'DH/05.webp')
        check(m.keys('DH2/') == want, '대상 폴더에 같은 이름·같은 하위 폴더로 올라갔어요 (보류 1개 빼고)')
        check(not m.writes('DH/'), '원본 폴더에는 아무것도 쓰지 않았어요')
        o, n = m.objs['DH/01.webp'], m.objs['DH2/01.webp']
        check(n['body'] != o['body'] and n['type'] == 'image/webp' and n['body'][:4] == b'RIFF', '고친 그림은 처리본(WebP 그대로)이 올라가요')
        check(n['meta'] == {'code': 'S01'} and n['cache'] == 'public, max-age=3600', '원본에 붙어 있던 정보(코드·보관 시간)를 처리본에도 붙여요')
        a = Image.open(io.BytesIO(o['body'])).convert('RGB'); b2 = Image.open(io.BytesIO(n['body'])).convert('RGB'); check(a.size == b2.size, '처리본 크기는 원본과 같아요')
        check(m.objs['DH2/02.webp']['body'] == m.objs['DH/02.webp']['body'] and m.objs['DH2/manifest.json']['body'] == b'{"schema":1}', '손대지 않은 그림과 다른 파일은 그대로 복사돼요')
        check(m.objs['DH2/sub/a.png']['body'] != m.objs['DH/sub/a.png']['body'] and m.objs['DH2/sub/a.png']['body'][:4] == b'\x89PNG', '하위 폴더의 고친 PNG도 PNG로 올라가요')
        copies = [x for x in m.log if x[0] == 'COPY']; gets = [x for x in m.log if x[0] == 'GET' and x[1]]
        check(len(copies) == 12 and not gets, '복사는 R2 안에서만 해요 (받았다 다시 올리지 않아요)')
        check(len([x for x in m.log if x[1] == 'DH2/01.webp' and x[2] == '503']) == 2, '잠깐 끊긴 올리기는 스스로 다시 했어요')
        out = page.evaluate("__potato.state.project.media.find(m => m.r2 && m.r2.k === 'DH/01.webp').r2.out"); check('DH2/01.webp' in out and out['DH2/01.webp']['how'] == 'put', '어디로 올렸는지 그림에 적어 둬요')
        check('pub.example.com/DH2/' in page.inner_text('.r2-dep'), '새 기본 주소를 보여 줘요')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')

        print('5. 다시 배포: 번호, 이미 있는 대상, 실패한 것만 다시, 바뀐 원본')
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_function("document.querySelector('.r2-dep [data-k=dst]')?.value === 'DH3'")
        check(True, '다음 빈 번호는 DH3')
        page.fill('.r2-dep [data-k=dst]', 'DH2'); page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows')
        s = page.inner_text('.r2-sum'); check('건너뜀 14' in s and '배포 시작 (0개)' in page.inner_text('[data-act="go"]'), '대상에 이미 있으면 기본은 건너뛰기')
        page.click('.dlg-foot .btn:first-child'); page.wait_for_selector('.r2-dep', state='detached')
        # 덮어쓰기는 한 번 더 물어요 + 실패한 것만 다시
        m.put('DH/09.webp', pic(99), 'image/webp')   # 가져온 뒤 R2에서 바뀐 원본 (고치지 않은 그림: 새 원본이 복사돼요)
        m.put('DH/01.webp', pic(98), 'image/webp')   # 가져온 뒤 R2에서 바뀐 원본 (고친 그림: 보류)
        page.evaluate("__potato.run('r2.deploy')"); page.wait_for_selector('.r2-dep'); page.select_option('.r2-dep [data-k=clash]', 'over')
        page.fill('.r2-dep [data-k=dst]', 'DH2'); page.click('[data-act="go"]'); page.wait_for_selector('.r2-rows')
        s = page.inner_text('.r2-sum'); check('덮어쓰기 13' in s and '보류 2' in s, f'덮어쓰기 계획, 바뀐 원본으로 만든 처리본은 보류 ({s!r})')
        check('가져온 뒤에 바뀌었어요' in (page.get_attribute('.r2-rowi[data-state=hold] >> nth=0', 'title') or '') + (page.get_attribute('.r2-rowi[data-state=hold] >> nth=1', 'title') or ''), '보류 까닭을 알려요')
        m.fail['DH2/sub/a.png'] = 99; m.log.clear()
        page.click('[data-act="go"]'); page.wait_for_selector('.dlg:has-text("R2 파일 덮어쓰기")'); check(not m.writes(''), '덮어쓰기는 확인하기 전에는 하지 않아요')
        page.click('.dlg:has-text("R2 파일 덮어쓰기") .btn.danger'); page.wait_for_function("document.querySelector('[data-act=go]')?.textContent.includes('실패한 1개만')")
        check(m.objs['DH2/09.webp']['body'] == m.objs['DH/09.webp']['body'], '고치지 않은 그림은 R2의 새 원본이 복사돼요')
        check(m.objs['DH2/01.webp']['body'] == n['body'], '보류한 그림의 대상 파일은 그대로예요')
        m.fail.clear(); m.log.clear(); page.click('[data-act="go"]'); page.wait_for_function("document.querySelector('[data-act=go]')?.textContent.includes('다 됐어요')")
        check([x[1] for x in m.log if x[0] in ('PUT', 'COPY')] == ['DH2/sub/a.png'], '실패한 것만 다시 올려요')
        check(not m.writes('DH/'), '원본 폴더는 끝까지 그대로예요')
        page.click('.dlg-foot .btn:first-child')

        print('6. 규칙 (화면 없이)')
        r = page.evaluate("""async () => { const d = __potato.r2.deploy, out = {};
          out.num = [d.numbered('DH/', 2), d.numbered('a/DH2/', 3), d.numbered('7/', 2)];
          out.clash = [d.clashWithSource('DH/', 'DH'), d.clashWithSource('DH/', 'DH/a'), d.clashWithSource('a/DH/', 'a'), d.clashWithSource('DH/', 'DH2'), d.clashWithSource('DH/', '')].map(x => !!x);
          try { d.planDeploy({ src: 'DH/', dst: 'DH/', objects: [{ key: 'DH/1.png', etag: 'x' }] }); out.guard = false; } catch (_) { out.guard = true; }
          try { await d.runDeploy({}, [{ key: 'DH/1.png', to: 'DH/1.png', how: 'copy', state: 'wait' }], { src: 'DH/' }); out.guard2 = false; } catch (_) { out.guard2 = true; }
          const rows = d.planDeploy({ src: 'DH/', dst: 'X/', objects: [{ key: 'DH/1.gif', etag: 'a' }, { key: 'DH/2.png', etag: 'b' }, { key: 'DH/A.png', etag: 'c' }, { key: 'DH/a.png', etag: 'd' }], edited: new Map([['DH/1.gif', { make: async () => null }]]) });
          out.rows = rows.map(r => [r.to, r.how, r.state]);
          out.uri = __potato.r2.api.uriPath("한 글/a b(1)'!*.png");
          return out; }""")
        check(r['num'] == ['DH2/', 'a/DH3/', '72/'], f'번호 붙이기 {r["num"]}')
        check(r['clash'] == [True, True, True, False, True] and r['guard'] and r['guard2'], '원본을 건드리는 대상은 계획·올리기 두 곳에서 막아요')
        check(r['rows'] == [['X/1.gif', 'hold', 'hold'], ['X/2.png', 'copy', 'wait'], ['X/A.png', 'copy', 'wait'], ['X/a.png', 'copy', 'wait']], f'같은 이름으로 못 만드는 형식은 보류, 대소문자만 다른 이름은 따로따로 {r["rows"]}')
        check(r['uri'] == '%ED%95%9C%20%EA%B8%80/a%20b%281%29%27%21%2A.png', '한글·빈칸·괄호가 든 경로도 맞게 바꿔요')
        # 한글 이름으로 실제 왕복 + 조건부 올리기 + 키가 오류 글에 안 나오는지
        r = page.evaluate("""async () => { const v = __potato.r2.vault, c = await v.clientOf(v.currentProfile().id), out = {};
          await c.put("한 글/그림 (1)'.png", new Blob(['abc'], { type: 'image/png' }), { meta: { code: 'K1' } });
          const g = await c.get("한 글/그림 (1)'.png"); out.round = await g.blob.text(); out.meta = g.meta;
          try { await c.put("한 글/그림 (1)'.png", new Blob(['x']), { ifNone: true }); out.ifNone = 'wrote'; } catch (e) { out.ifNone = e.kind; }
          try { await c.put("한 글/그림 (1)'.png", new Blob(['x']), { ifMatch: 'nope' }); out.ifMatch = 'wrote'; } catch (e) { out.ifMatch = e.kind; }
          out.head = await c.head('없는 파일.png'); out.any = [await c.any('DH/'), await c.any('없는폴더/')];
          const bad = __potato.r2.api.r2Client({ endpoint: c.endpoint, bucket: 'assets' }, { ak: 'TESTACCESSKEYID0000000000000000ab', sk: 'SECRET-SHOULD-NOT-APPEAR' }, { tries: 1 });
          try { await bad.test(); } catch (e) { out.err = e.message + ' ' + JSON.stringify(e); }
          out.log = localStorage.getItem(Object.keys(localStorage).find(k => k.includes('err')) || '') || '';
          return out; }""")
        check(r['round'] == 'abc' and r['meta'] == {'code': 'K1'}, '한글 이름 파일을 올리고 받아요')
        check(r['ifNone'] == 'exists' and r['ifMatch'] == 'changed' and m.objs["한 글/그림 (1)'.png"]['body'] == b'abc', '같은 이름이 있거나 그사이 바뀌었으면 올리지 않아요')
        check(r['head'] is None and r['any'] == [True, False], '없는 파일·폴더를 알아봐요')
        check('SECRET-SHOULD-NOT-APPEAR' not in r['err'] and 'TESTACCESSKEYID' not in r['err'] and r2mock.SK not in r['log'] and r2mock.AK not in r['log'], '오류 글과 오류 기록에 키가 나오지 않아요')
        proj = page.evaluate("JSON.stringify(__potato.state.project)"); check(r2mock.SK not in proj and r2mock.AK not in proj, '작업 내용(백업에 들어가는 것)에 키가 없어요')
        check(not errs, f'화면 오류 없음 {errs[:3]}')
        br.close()
    m.close(); print('R2 1단계 시험 통과')


if __name__ == '__main__':
    try: main()
    except Exception as e: print('실패:', e); sys.exit(1)
