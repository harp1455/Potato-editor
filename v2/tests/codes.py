"""이미지 코드 폴더 정리: 프롬프트 읽고 쓰기(글자 수는 UTF-16), 번호 고정·빈 번호, 새 작품 처음 올리기, 첫 정리, 이어서 작업, R2 올리기 연계.
가짜 R2(r2mock.py)를 띄워서 진짜 화면으로 시험해요. 예시와 기대 값은 docs/pote-studio-image-folder-spec.md 10절."""
import importlib.util, io, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('r2mock', HERE / 'r2mock.py'); r2mock = importlib.util.module_from_spec(spec); spec.loader.exec_module(r2mock)
URL = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
READY = 'window.__potato && __potato.r2 && __potato.codes && __potato.image'

ORIG = """-형식: `![](https://k7m.kr/DH/{상황})`상황코드=2자리 숫자
## {상황}코드분류
01=무표정, 02=비웃음, 03=부끄, 04=메롱, 05=쓰다듬어짐, 06=식사,
### 수음
07=혼자, 08=샤워 중,
### 🄲=삽입주체(하는 쪽)
09=정상위삽입, 10=후배위삽입,
### 군인모드
11=심통, 12=경례,
-코드범위고정:01~12/범위 내에서만 선택/이 목록에 없는 숫자는 절대 생성 금지
첫 인사에서는 `![](https://k7m.kr/DH/04)`를 먼저 보여 준다."""
OUT1 = """-형식: `![](https://k7m.kr/DH/{분류}/{상황})`분류=머리말의 영문 코드, 상황코드=2자리 숫자
## {상황}코드분류
# A 코드(감정표현)
01=무표정, 02=비웃음, 03=부끄, 04=메롱
# S 코드(상황)
01=쓰다듬어짐, 02=식사
# H 코드(수음)
01=혼자, 02=샤워 중
# T 코드(🄲=삽입주체(하는 쪽))
01=정상위삽입, 02=후배위삽입
# M 코드(군인모드)
01=심통, 02=경례
-코드범위고정:A 01~04, S 01~02, H 01~02, T 01~02, M 01~02/범위 내에서만 선택/이 목록에 없는 숫자는 절대 생성 금지
첫 인사에서는 `![](https://k7m.kr/DH/A/04)`를 먼저 보여 준다."""
OUT2 = """-형식: `![](https://k7m.kr/DH/{분류}/{상황})`분류=머리말의 영문 코드, 상황코드=2자리 숫자
## {상황}코드분류
# A 코드(감정표현)
01=무표정, 03=부끄, 04=메롱, 05=윙크
# S 코드(상황)
01=쓰다듬어짐, 02=식사
# H 코드(수음)
01=혼자, 02=샤워 중
# T 코드(🄲=삽입주체(하는 쪽))
01=정상위삽입, 02=후배위삽입
# B 코드(🄲=피삽입(당하는 쪽))
01=정상위피삽입, 02=후배위피삽입
# M 코드(군인모드)
01=심통, 02=경례, 03=비웃음
-코드범위고정:A 01·03~05, S 01~02, H 01~02, T 01~02, B 01~02, M 01~03/범위 내에서만 선택/이 목록에 없는 숫자는 절대 생성 금지
첫 인사에서는 `![](https://k7m.kr/DH/A/04)`를 먼저 보여 준다."""
NEW = """-형식: `![](https://k7m.kr/NW/{분류}/{상황})`분류=머리말의 영문 코드, 상황코드=2자리 숫자
## {상황}코드분류
# A 코드(감정표현)
01=무표정, 02=웃음
# H 코드(수음)
01=혼자
-코드범위고정:A 01~02, H 01/범위 내에서만 선택/이 목록에 없는 숫자는 절대 생성 금지"""
u16 = lambda s: len(s.encode('utf-16-le')) // 2


def pic(i, fmt='WEBP', size=(48, 64)):
    im = Image.new('RGB', size, (20 + i * 17 % 200, 60 + i * 31 % 150, 200 - i * 13 % 180)); b = io.BytesIO(); im.save(b, fmt, lossless=True) if fmt == 'WEBP' else im.save(b, fmt); return b.getvalue()


def check(c, what):
    if not c: raise AssertionError(what)
    print('  ok', what)


# 화면에 그림을 넣는 길: 파일 고르기 창 대신 같은 함수(addSources)에 파일을 만들어 넘겨요 (하위 폴더 이름까지 줄 수 있게)
ADD = """async list => { const d = window.__codes; const fs = []; for (const [dir, name, n] of list) { const c = document.createElement('canvas'); c.width = 8 + n; c.height = 8; c.getContext('2d').fillRect(0, 0, 4, 4); const b = await new Promise(r => c.toBlob(r, 'image/png')); fs.push(d.srcOfFile({ file: new File([b], name, { type: 'image/png' }), dir })); } d.addSources(fs); }"""


def main():
    m = r2mock.Mock(); errs = []
    for i in range(1, 13): m.put(f'DH/{i:02d}', pic(i), 'image/webp')
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(15000)
        ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.route('https://**', lambda r: r.abort())
        page.goto(URL); page.wait_for_function(READY); page.click('text="아니요"')
        pf = page.evaluate("""async ([url, b, ak, sk]) => { const v = __potato.r2.vault, p = v.saveProfile({ name: '시험 연결', account: 'acc', bucket: b, endpoint: url, publicUrl: 'https://k7m.kr' }); await v.setSecret(p.id, ak, sk); return p.id; }""", [m.url, r2mock.BUCKET, r2mock.AK, r2mock.SK])
        page.evaluate("window.__poteR2PubFetch = async u => ({ ok: true, blob: async () => new Blob(['x']) })")   # 공개 주소 확인은 흉내 (가짜 도메인이라)
        opened = lambda init='{}': (page.evaluate(f"window.__codes = __potato.codes.ui.codesDialog({init})"), page.wait_for_selector('.ic'))
        tab = lambda k: page.click(f'.ic-step[data-tab="{k}"]')
        table = lambda: page.evaluate("JSON.parse(JSON.stringify(__codes.table()))")
        out = lambda: page.input_value('.ic [data-k="out"]')

        print('1. 계산: 지침서 예시와 글자 수 (UTF-16)')
        r = page.evaluate("""([orig]) => { const C = __potato.codes.core, p = C.parsePrompt(orig), t = C.fromFlat(p); t.src = orig;
          const sug = t.folders.map(f => f.code + ':' + f.name + ':' + t.assets.filter(a => a.folder === f.id).length); t.folders.at(-1).code = 'M'; C.confirm(t);
          return { kind: p.kind, sug, o1: C.buildPrompt(t), off: C.buildPrompt(t, { fix: false }), nums: ['04.webp', '4.png', 'DH_04', 'DH_04_v2.png', '04 (2).webp', '04 복사본.png'].map(C.fileNumber), range: C.rangeText([1, 3, 4, 5]), big: C.pad(100) + C.pad(7) }; }""", [ORIG])
        check(u16(ORIG) == 282 and r['kind'] == 'flat', '예시 입력은 282자, 한 줄 번호 형식으로 읽어요')
        check(r['sug'][:4] == ['A:감정표현:4', 'S:상황:2', 'H:수음:2', 'T:🄲=삽입주체(하는 쪽):2'] and r['sug'][4].endswith(':군인모드:2'), f'자동 제안: 감정 A, 상황 S, 수음 H, 탑 T, 그 밖은 다음 글자 {r["sug"]}')
        check(r['o1'] == OUT1 and u16(r['o1']) == 373, '첫 정리 출력이 지침서와 같아요 (373자)')
        check(r['off'].endswith('https://k7m.kr/DH/04)`를 먼저 보여 준다.'), '목록 밖 주소 바꾸기를 끄면 그 줄은 한 글자도 안 바뀌어요')
        check(r['nums'] == [4] * 6 and r['range'] == '01·03~05' and r['big'] == '10007', '파일 이름의 옛 번호 읽기, 빈 번호를 뺀 범위, 세 자리 번호')

        print('2. 새 작품 처음 올리기: 그림에서 시작 → 폴더 나눠 올리기 → 프롬프트')
        opened(json.dumps({'pf': pf, 'dir': 'NW'}))
        check(page.inner_text('.ic [data-k="mode"]') == '새 작품 처음 올리기', '프롬프트 없이 시작할 수 있어요')
        page.evaluate(ADD, [['x/A', '무표정.png', 1], ['x/A', '웃음.png', 2], ['x/H', '혼자.png', 3]])
        page.wait_for_selector('.ic-arow[data-asset="혼자"]')
        check(page.locator('.ic-frow[data-folder]').count() == 2 and page.locator('.ic-arow[data-asset]').count() == 3, '하위 폴더 A·H가 폴더가 되고 그림마다 에셋이 생겨요')
        check('temp' in page.get_attribute('.ic-arow[data-asset="웃음"] [data-k="addr"]', 'class') and page.inner_text('.ic-arow[data-asset="웃음"] [data-k="addr"]') == 'A/02', '확정 전에는 예상 번호예요')
        page.fill('.ic-frow[data-folder="A"] .ic-fname', '감정표현'); page.press('.ic-frow[data-folder="A"] .ic-fname', 'Tab')
        page.fill('.ic-frow[data-folder="H"] .ic-fname', '수음'); page.press('.ic-frow[data-folder="H"] .ic-fname', 'Tab')
        tab('prompt'); check(page.locator('.ic [data-act="copy"]').is_disabled() and page.locator('.ic [data-k="draft"]').count() == 1, '확정 전에는 프롬프트를 복사할 수 없어요'); tab('edit')
        page.click('.ic [data-act="confirm"]'); page.click('.dlg-foot .btn.primary >> text="확정"')
        page.wait_for_function("document.querySelector('.ic-arow[data-asset=\"웃음\"] [data-k=addr]') && !document.querySelector('.ic-arow[data-asset=\"웃음\"] [data-k=addr]').classList.contains('temp')")
        tab('up'); check(page.input_value('.ic [data-k="prefix"]') == 'https://k7m.kr/NW/', '주소 앞부분은 연결의 공개 주소와 작품 폴더로 만들어요')
        page.click('.ic [data-act="plan"]'); page.wait_for_selector('.ic-rows .r2-rowi[data-to]')
        check(sorted(page.locator('.ic-rows .r2-rowi[data-to]').evaluate_all("l => l.map(x => x.dataset.to)")) == ['NW/A/01', 'NW/A/02', 'NW/H/01'], '올라갈 이름을 먼저 보여 줘요')
        check(not m.writes('NW/'), '보기만 해서는 아무것도 올라가지 않아요')
        page.click('.ic [data-act="go"]'); page.wait_for_selector('.ic-done')
        check(m.keys('NW/') == ['NW/A/01', 'NW/A/02', 'NW/H/01'] and m.objs['NW/A/01']['type'] == 'image/png', '확장자 없이 올라가고 파일 종류는 그림이에요')
        check(out() == NEW and u16(NEW) == 176, '끝난 화면에 프롬프트가 함께 나와요 (176자)')
        page.click('.ic-done [data-act="copy"]'); check(page.evaluate("navigator.clipboard.readText()") == NEW, '프롬프트 복사')
        check(all(a['up'] == 'yes' for a in table()['assets']), '올린 에셋은 올림으로 적어요')
        tab('edit'); page.evaluate("document.querySelector('.ic-more').open = true"); page.fill('.ic-more [data-k="paste"]', NEW); page.click('.ic-more [data-act="read"]')
        page.wait_for_selector('.ic [data-k="note"]'); check('0건' in page.inner_text('.ic [data-k="note"]'), '만든 프롬프트를 다시 붙여넣으면 바뀐 것 0건으로 읽어요')
        page.click('.dlg-foot .btn >> text="닫기"')

        print('3. 기존 작품 첫 정리: R2에 있는 DH/01~12를 폴더로')
        opened(json.dumps({'pf': pf, 'dir': 'DH'}))
        page.fill('.ic [data-k="paste"]', ORIG); page.click('.ic [data-act="read"]'); page.wait_for_selector('.ic-arow[data-asset="경례"]')
        check(page.inner_text('.ic [data-k="mode"]') == '첫 정리' and page.locator('.ic-frow[data-folder]').count() == 5, '한 줄 번호 프롬프트를 읽어 폴더 5개를 제안해요')
        last = page.locator('.ic-frow[data-folder]').nth(4).locator('.ic-code'); last.fill('M'); last.press('Tab'); page.wait_for_selector('.ic-frow[data-folder="M"]')
        check(page.inner_text('.ic-arow[data-asset="경례"] [data-k="addr"]') == 'M/02' and page.inner_text('.ic-arow[data-asset="쓰다듬어짐"] [data-k="addr"]') == 'S/01', '폴더 코드를 고치면 예상 번호가 바로 바뀌어요')
        page.select_option('.ic-arow[data-asset="식사"] select', label='A'); page.wait_for_function("document.querySelector('.ic-arow[data-asset=\"식사\"] [data-k=addr]').textContent === 'A/05'")
        page.click('.ic [data-act="reset"]'); page.wait_for_function("document.querySelector('.ic-arow[data-asset=\"식사\"] [data-k=addr]').textContent === 'S/02'")
        check(True, '확정 전에는 옮기면 번호가 다시 계산되고, 처음 제안으로 되돌릴 수 있어요')
        last = page.locator('.ic-frow[data-folder]').nth(4).locator('.ic-code'); last.fill('M'); last.press('Tab'); page.wait_for_selector('.ic-frow[data-folder="M"]')
        page.click('.ic [data-act="confirm"]'); page.click('.dlg-foot .btn.primary >> text="확정"'); page.wait_for_selector('.ic [data-k="note"]')
        t = table(); addr = {a['label']: f"{a['cur']['code']}/{a['cur']['n']:02d}" for a in t['assets']}
        check(addr['메롱'] == 'A/04' and addr['쓰다듬어짐'] == 'S/01' and addr['샤워 중'] == 'H/02' and addr['후배위삽입'] == 'T/02' and addr['경례'] == 'M/02', '확정한 번호가 지침서와 같아요')
        tab('prompt'); check(page.locator('.ic [data-k="outside"] input').count() == 1 and out() == OUT1, '목록 밖의 옛 주소 1곳을 미리 보여 주고 함께 바꿔요')
        check('282' in page.inner_text('.ic [data-k="len"]') and '373' in page.inner_text('.ic [data-k="len"]') and '+91' in page.inner_text('.ic [data-k="len"]'), '글자 수를 원본·새것·차이로 보여 줘요')
        check('아직 R2에 없는 주소 12개' in page.inner_text('.ic [data-k="notUp"]'), '아직 안 올린 주소를 알려 줘요')
        page.uncheck('.ic [data-k="outside"] input'); check(out().endswith('https://k7m.kr/DH/04)`를 먼저 보여 준다.'), '끄면 그 줄은 그대로예요'); page.check('.ic [data-k="outside"] input')
        tab('up'); page.click('.ic [data-act="plan"]'); page.wait_for_selector('.ic-rows .r2-rowi[data-to]')
        check(page.locator('.ic-rows .r2-rowi[data-to]').count() == 12 and 'R2 안 복사 12' in page.inner_text('.ic [data-k="upsum"]'), 'PC에 그림이 없어도 R2 안에서 복사해요')
        page.click('.ic [data-act="go"]'); page.wait_for_selector('.ic-done')
        check(len(m.keys('DH/')) == 24 and all(f'DH/{i:02d}' in m.objs for i in range(1, 13)) and m.objs['DH/A/04']['body'] == m.objs['DH/04']['body'] and m.objs['DH/M/02']['body'] == m.objs['DH/12']['body'], '새 주소 12개가 생기고 옛 파일 12개는 그대로 남아요')
        check(not [x for x in m.log if x[0] == 'GET' and x[1].startswith('DH/')], '복사하려고 그림을 내려받지 않아요')
        check(out() == OUT1 and page.locator('.ic-done [data-k="notUp"]').count() == 0, '끝난 화면의 프롬프트가 지침서와 같아요')

        print('4. 이어서 작업: 신규 에셋, 모드 폴더 추가, 분류 옮기기')
        tab('edit'); check(page.inner_text('.ic [data-k="mode"]') == '이어서 작업', '확정한 뒤에는 이어서 작업이에요')
        page.evaluate("document.querySelector('.ic-more').open = true"); page.fill('.ic-more [data-k="paste"]', OUT1); page.click('.ic-more [data-act="read"]'); page.wait_for_selector('.ic [data-k="note"]')
        check('0건' in page.inner_text('.ic [data-k="note"]') and page.locator('.ic [data-act="confirm"]').is_disabled(), '정리된 프롬프트를 다시 읽으면 변경 0건이에요')
        page.select_option('.ic [data-k="addTo"]', index=0); page.fill('.ic [data-k="newLabels"]', '윙크'); page.click('.ic [data-act="addAssets"]')
        page.fill('.ic [data-k="newCode"]', 'B'); page.fill('.ic [data-k="newName"]', '🄲=피삽입(당하는 쪽)'); page.click('.ic [data-act="addFolder"]'); page.wait_for_selector('.ic-frow[data-folder="B"]')
        page.locator('.ic-frow[data-folder="B"] button[title="위로"]').click(); page.wait_for_function("[...document.querySelectorAll('.ic-frow[data-folder]')].map(x => x.dataset.folder).join() === 'A,S,H,T,B,M'")
        page.fill('.ic [data-k="newLabels"]', '정상위피삽입, 후배위피삽입'); page.click('.ic [data-act="addAssets"]'); page.click('.ic-chip[data-chip=""]')
        page.check('.ic-arow[data-asset="비웃음"] input[type=checkbox]'); page.select_option('.ic [data-k="moveTo"]', label='M 군인모드'); page.click('.ic [data-act="move"]')
        check(page.inner_text('.ic-arow[data-asset="비웃음"] [data-k="st"]') == '이동 예정' and page.inner_text('.ic-arow[data-asset="비웃음"] [data-k="addr"]') == 'M/03', '옮긴 에셋은 그 폴더의 다음 번호를 받아요')
        check('추가 3, 이동 1' in page.inner_text('.ic [data-k="pend"]'), '확정할 변경을 요약해 줘요')
        page.click('.ic [data-act="confirm"]'); page.click('.dlg-foot .btn.primary >> text="확정"'); page.wait_for_function("document.querySelector('.ic [data-k=pend]').textContent.includes('없어요')")
        t = table(); addr = {a['label']: f"{a['cur']['code']}/{a['cur']['n']:02d}" for a in t['assets']}
        check(addr['윙크'] == 'A/05' and addr['정상위피삽입'] == 'B/01' and addr['후배위피삽입'] == 'B/02' and addr['비웃음'] == 'M/03' and addr['메롱'] == 'A/04' and addr['경례'] == 'M/02', '새 번호만 생기고 나머지 주소는 그대로예요')
        page.click('.ic [data-act="holes"]'); check(page.locator('.ic-hole').count() == 1 and page.locator('.ic-hole[data-hole="A/02"]').count() == 1, '빈 번호 A/02를 보여 줘요'); page.locator('.dlg-back').last.locator('.dlg-foot .btn').click()
        page.select_option('.ic [data-k="addTo"]', index=0); page.fill('.ic [data-k="newLabels"]', '하품'); page.click('.ic [data-act="addAssets"]')
        check(page.inner_text('.ic-arow[data-asset="하품"] [data-k="addr"]') == 'A/06', '빈 번호 A/02는 새 에셋에 다시 주지 않아요 (A/06)')
        page.click('.ic [data-act="revert"]'); page.wait_for_function("!document.querySelector('.ic-arow[data-asset=\"하품\"]')")
        tab('prompt'); check(out() == OUT2 and u16(OUT2) == 435, '이어서 작업 출력이 지침서와 같아요 (435자)')
        page.evaluate("document.querySelectorAll('.ic-more').forEach(x => x.open = true)"); page.fill('.ic [data-k="swapIn"]', 'a https://k7m.kr/DH/A/02 b https://k7m.kr/DH/02 c https://k7m.kr/DH/021'); page.click('.ic [data-act="swap"]')
        check(page.input_value('.ic [data-k="swapOut"]') == 'a https://k7m.kr/DH/M/03 b https://k7m.kr/DH/M/03 c https://k7m.kr/DH/021', '다른 글의 옛 주소를 지금 주소로 바꿔요 (이어지는 숫자가 다른 주소는 그대로)')
        tab('files'); page.evaluate(ADD, [['', '윙크.png', 1], ['', '정상위.png', 2], ['', '후배위.png', 3], ['', 'DH_04.png', 4], ['', 'DH_04_v2.png', 5]])
        page.wait_for_selector('.ic-lost'); check(page.locator('.ic-lost').count() == 3 and page.locator('.ic-dup[data-dup="메롱"] input').count() == 2, '옛 번호로 맞추고, 못 맞춘 그림과 겹친 그림을 따로 보여 줘요')
        for name, label in [('윙크.png', 'A/05 윙크'), ('정상위.png', 'B/01 정상위피삽입'), ('후배위.png', 'B/02 후배위피삽입')]: page.select_option(f'.ic-lost[data-lost="{name}"] select', label=label)
        page.wait_for_function("!document.querySelector('.ic-lost')")
        tab('up'); page.select_option('.ic [data-k="only"]', 'all'); page.select_option('.ic [data-k="clash"]', 'over'); page.click('.ic [data-act="plan"]'); page.wait_for_selector('.ic-rows .r2-rowi[data-to]')
        check(page.get_attribute('.ic-rows .r2-rowi[data-to="DH/A/04"]', 'data-state') == 'hold' and '하나를 골라' in page.inner_text('.ic-rows .r2-rowi[data-to="DH/A/04"]'), '겹친 그림은 고르기 전에는 보류돼요')
        page.click('.ic [data-act="back"]'); page.select_option('.ic [data-k="only"]', 'changed'); page.select_option('.ic [data-k="clash"]', 'skip')
        m.fail['DH/B/02'] = 9; page.click('.ic [data-act="plan"]'); page.wait_for_selector('.ic-rows .r2-rowi[data-to]')
        check(sorted(page.locator('.ic-rows .r2-rowi[data-to]').evaluate_all("l => l.map(x => x.dataset.to)")) == ['DH/A/05', 'DH/B/01', 'DH/B/02', 'DH/M/03'], '바뀐 것만: 4개만 올라가요')
        check('R2 안 복사' in page.inner_text('.ic-rows .r2-rowi[data-to="DH/M/03"]') and 'DH/A/02' in page.inner_text('.ic-rows .r2-rowi[data-to="DH/M/03"]'), '옮긴 에셋의 원본은 옛 주소(DH/A/02)에서 찾아요')
        page.click('.ic [data-act="go"]'); page.wait_for_selector('.ic-done', timeout=60000)
        check(page.get_attribute('.ic-rows .r2-rowi[data-to="DH/B/02"]', 'data-state') == 'fail' and 'DH/B/02' not in m.objs and 'DH/B/01' in m.objs, '하나가 실패해도 나머지는 올라가요')
        check('아직 R2에 없는 주소 1개' in page.inner_text('.ic-done [data-k="notUp"]'), '끝난 화면에 아직 R2에 없는 주소를 알려 줘요')
        page.check('.ic-done [data-k="skipMissing"]'); check('후배위피삽입' not in out() and 'B 01, M 01~03' in out(), '그 에셋을 빼고 복사할 수 있어요')
        m.fail.clear(); page.click('.ic [data-act="retry"]'); page.wait_for_function("document.querySelector('.ic-rows .r2-rowi[data-to=\"DH/B/02\"]').dataset.state === 'ok'")
        check(m.objs['DH/M/03']['body'] == m.objs['DH/A/02']['body'] and 'DH/A/02' in m.objs, 'DH/M/03은 DH/A/02를 복사한 것이고 DH/A/02는 남아 있어요')
        page.click('.ic [data-act="back"]'); page.click('.ic [data-act="plan"]'); page.wait_for_function("document.querySelector('.ic [data-k=upsum]')")
        check(page.locator('.ic-rows .r2-rowi[data-to]').count() == 0, '다시 바뀐 것만 올리면 올릴 것이 0개예요')
        check(not [x for x in m.log if x[0] == 'DELETE'], 'R2에서 지운 파일은 하나도 없어요')

        print('5. 폴더 코드 고침, 손으로 더한 번호, 코드표 없이 되살리기')
        page.click('.ic [data-act="back"]'); tab('edit')
        mc = page.locator('.ic-frow[data-folder="M"] .ic-code'); mc.fill('G'); mc.press('Tab'); page.wait_for_selector('.ic-frow[data-folder="G"]')
        check('폴더 코드 바뀜 3' in page.inner_text('.ic [data-k="pend"]'), '폴더 코드를 고치면 바뀌는 주소 수를 알려 줘요')
        page.click('.ic [data-act="confirm"]'); check('주소 3개가 바뀝니다' in page.inner_text('.dlg-back:last-child .dlg-text'), '확정 전에 한 번 더 경고해요'); page.click('.dlg-foot .btn >> text="취소"')
        page.click('.ic [data-act="revert"]'); page.wait_for_selector('.ic-frow[data-folder="M"]')
        page.evaluate("document.querySelector('.ic-more').open = true"); page.fill('.ic-more [data-k="paste"]', OUT2.replace('05=윙크', '05=윙크, 02=하품')); page.click('.ic-more [data-act="read"]'); page.wait_for_selector('.ic [data-k="err"]')
        check('빈 번호' in page.inner_text('.ic [data-k="err"]') and len(table()['assets']) == 15, '빈 번호를 손으로 다시 쓰면 막아요')
        page.fill('.ic-more [data-k="paste"]', OUT2.replace('05=윙크', '05=윙크, 06=하품')); page.click('.ic-more [data-act="read"]'); page.wait_for_selector('.ic-arow[data-asset="하품"]')
        check(page.inner_text('.ic-arow[data-asset="하품"] [data-k="addr"]') == 'A/06', '손으로 더한 새 번호는 새 에셋으로 받아들여요')
        stored = page.evaluate("JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])))"); check(r2mock.SK not in stored and r2mock.AK not in stored, '코드표에 키가 들어가지 않아요')
        page.select_option('.ic [data-k="work"]', '+'); page.wait_for_selector('.ic [data-act="read"]'); page.fill('.ic [data-k="paste"]', OUT2); page.click('.ic [data-act="read"]'); page.wait_for_selector('.ic-arow[data-asset="윙크"]')
        t = table(); check('되살렸어요' in page.inner_text('.ic [data-k="note"]') and next(f for f in t['folders'] if f['code'] == 'A')['last'] == 5, '코드표 없이 프롬프트만으로 되살리고 A의 다음 번호는 06이에요')
        page.click('.ic [data-act="holes"]'); check(page.locator('.ic-hole[data-hole="A/02"]').count() == 1, '건너뛴 번호는 빈 번호로 적어요'); page.locator('.dlg-back').last.locator('.dlg-foot .btn').click()
        n = page.locator('.ic [data-k="work"] option').count(); page.click('.ic [data-act="delWork"]'); page.click('.dlg-foot .btn.danger'); page.wait_for_function(f"document.querySelectorAll('.ic [data-k=work] option').length === {n}")
        check(len(page.evaluate("__potato.codes.ui.tableList()")) == 2, '작품의 코드표를 지울 수 있어요 (R2는 그대로)')
        page.click('.dlg-foot .btn >> text="닫기"')

        print('5-1. 다시 읽을 때 묻기, 지운 폴더 되살리기, 끌어서 순서 바꾸기, 줄에 그림 놓기, 확장자')
        opened(json.dumps({'pf': pf, 'dir': 'NW'})); page.wait_for_selector('.ic-arow[data-asset="혼자"]')
        page.evaluate("document.querySelector('.ic-more').open = true"); page.fill('.ic-more [data-k="paste"]', NEW.replace('02=웃음', '02=미소').replace('# H 코드(수음)\n01=혼자\n', '').replace(', H 01', '')); page.click('.ic-more [data-act="read"]')
        page.wait_for_selector('.ic-ask'); check('A/02 웃음 → 미소' in page.inner_text('.ic-ask') and 'H/01 혼자' in page.inner_text('.ic-ask'), '이름이 다르거나 프롬프트에 없는 에셋이 있으면 먼저 물어요')
        page.select_option('.ic-ask [data-k="syncLabels"]', 'table'); page.select_option('.ic-ask [data-k="syncMissing"]', 'drop'); page.click('.dlg-foot .btn.primary >> text="이대로 읽기"')
        page.wait_for_function("document.querySelector('.ic-arow[data-asset=\"혼자\"] [data-k=st]').textContent === '삭제 예정'")
        check(page.locator('.ic-arow[data-asset="웃음"]').count() == 1 and page.locator('.ic-arow[data-asset="미소"]').count() == 0, '고른 대로: 이름은 코드표 그대로, 없는 에셋은 삭제 예정')
        page.click('.ic [data-act="revert"]'); page.wait_for_function("document.querySelector('.ic-arow[data-asset=\"혼자\"] [data-k=st]').textContent === ''")
        page.select_option('.ic-arow[data-asset="혼자"] select', label='A'); page.click('.ic-frow[data-folder="H"] [data-act="delFolder"]'); page.wait_for_selector('.ic-frow[data-folder="H"] [data-act="undelFolder"]')
        check(True, '지우려던 폴더는 확정 전에 되살릴 수 있어요')
        page.click('.ic [data-act="confirm"]'); page.click('.dlg-foot .btn.primary >> text="확정"'); page.wait_for_selector('.ic [data-k="restore"]')
        check(page.locator('.ic-frow[data-folder="H"]').count() == 0 and page.inner_text('.ic-arow[data-asset="혼자"] [data-k="addr"]') == 'A/03', '확정하면 폴더가 사라지고 에셋은 옮겨 간 폴더의 번호를 받아요')
        page.select_option('.ic [data-k="restore"]', 'H'); page.wait_for_selector('.ic-frow[data-folder="H"]')
        check('다음 02' in page.inner_text('.ic-frow[data-folder="H"]'), '확정한 뒤 지운 폴더도 같은 코드로 되살리고 번호는 이어져요 (H/01은 빈 번호)')
        page.click('.ic-chip[data-chip="A"]'); page.fill('.ic [data-k="newLabels"]', 'a1, a2, a3'); page.click('.ic [data-act="addAssets"]'); page.wait_for_selector('.ic-arow[data-asset="a3"]')
        check(page.inner_text('.ic-arow[data-asset="a1"] [data-k="addr"]') == 'A/04' and page.locator('.ic-arow[data-asset="웃음"] .ic-grip').count() == 0, '확정된 에셋에는 끄는 손잡이가 없어요')
        page.drag_and_drop('.ic-grip[data-grip="a3"]', '.ic-arow[data-asset="a1"] .ic-label'); page.wait_for_function("document.querySelector('.ic-arow[data-asset=\"a3\"] [data-k=addr]').textContent === 'A/04'")
        check(page.inner_text('.ic-arow[data-asset="a1"] [data-k="addr"]') == 'A/05', '임시 에셋은 끌어서 순서를 바꾸면 예상 번호가 따라 바뀌어요')
        for label, name in [('a1', 'p.png'), ('a2', 'q.jpg')]:
            dt = page.evaluate_handle("n => { const dt = new DataTransfer(); dt.items.add(new File(['x'], n, { type: n.endsWith('png') ? 'image/png' : 'image/jpeg' })); return dt; }", name)
            page.dispatch_event(f'.ic-arow[data-asset="{label}"]', 'drop', {'dataTransfer': dt}); page.wait_for_function(f"document.querySelector('.ic-arow[data-asset=\"{label}\"] .ic-file').textContent === '그림 있음'")
        check(True, '에셋 줄에 그림을 끌어다 놓으면 그 에셋에 맞춰져요')
        tab('files'); check('섞여' in page.inner_text('.ic [data-k="extWarn"]'), '확장자가 섞이면 알려 줘요')
        tab('up'); check(page.is_checked('.ic [data-k="noExt"]') and page.is_disabled('.ic [data-k="suffix"]'), '확장자 없이 올리기가 켜져 있어요')
        page.uncheck('.ic [data-k="noExt"]'); page.fill('.ic [data-k="suffix"]', 'webp'); page.press('.ic [data-k="suffix"]', 'Tab'); page.click('.dlg-foot .btn.danger')
        page.wait_for_function("__codes.table().suffix === '.webp'"); t = table()
        check(all(a['up'] == 'redo' for a in t['assets'] if a.get('cur') and a['label'] in ('무표정', '웃음')), '확장자를 바꾸면 이미 올린 에셋은 다시 올려야 함으로 바뀌어요')
        tab('prompt'); check('{상황}.webp)' in out(), '주소 형식 줄에도 확장자가 붙어요')
        page.click('.dlg-foot .btn >> text="닫기"')

        print('6. 들어가는 길')
        check(page.evaluate("!!__potato.cmds().find(c => c.id === 'codes.open')"), '파일 메뉴에 이미지 코드 폴더 정리가 있어요')
        page.evaluate("__potato.run('codes.open')"); page.wait_for_selector('.ic'); page.click('.dlg-foot .btn >> text="닫기"')
        page.evaluate("__potato.run('r2.open')"); page.wait_for_selector('.r2-ex'); page.click('.r2-tree .r2-tn:text-is("DH")'); page.wait_for_function("document.querySelectorAll('.r2-item').length > 0")
        page.click('.r2-acts [data-act="codes"]'); page.wait_for_selector('.ic')
        check(page.input_value('.ic [data-k="name"]') == 'DH' and page.inner_text('.ic [data-k="mode"]') == '이어서 작업', 'R2 탐색기에서 그 폴더의 작품으로 바로 들어와요')
        check(not errs, f'화면 오류 없음 {errs[:3]}')
        br.close()
    m.close(); print('이미지 코드 폴더 정리 시험 통과')


if __name__ == '__main__':
    try: main()
    except Exception as e: print('실패:', e); sys.exit(1)
