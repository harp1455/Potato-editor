"""beta.17 검수 고침 3차 (흐린 명령의 까닭, 검수 57): 빈 작업만이 아니라 가장 흔한 상태에서도 흐린 메뉴 줄(작은 메뉴 안까지) 모두에 까닭이 있어요.
- 이미지: 그림 하나를 막 연 상태(레이어가 골라져 있음), 그림 둘, 말풍선을 고른 상태, 잠근 레이어를 고른 상태
- 영상: 장면 하나를 고른 상태·안 고른 상태, 자막을 고른 상태, 소리 파일을 넣고 아무것도 안 고른 상태
- 까닭이 그 상태에 맞는지도 봐요 (합치기·번역·숨긴 레이어·같은 폴더·잠금·장면 복제·소리). 명령 찾기에서 흐린 명령을 고르면 알림으로도 알려요
    python3 -I tests/b18_r2vc.py"""
import base64, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
URL = (HERE.parents[1] / 'dist/v2/index.html').as_uri()
PIC = """async name => { const c = document.createElement('canvas'); c.width = 320; c.height = 240; const g = c.getContext('2d'); g.fillStyle = '#527'; g.fillRect(0, 0, 320, 240); g.fillStyle = '#fc8'; g.fillRect(40, 40, 100, 100);
  const b = await new Promise(r => c.toBlob(r)); await __potato.image.importFiles([new File([b], name, { type: 'image/png' })], { asNew: true }); }"""
# 1초짜리 조용한 WAV (소리 줄을 만들 때)
WAV = base64.b64encode(b'RIFF' + (36 + 16000).to_bytes(4, 'little') + b'WAVEfmt ' + (16).to_bytes(4, 'little') + (1).to_bytes(2, 'little') + (1).to_bytes(2, 'little') + (8000).to_bytes(4, 'little') + (16000).to_bytes(4, 'little') + (2).to_bytes(2, 'little') + (16).to_bytes(2, 'little') + b'data' + (16000).to_bytes(4, 'little') + bytes(16000)).decode()


def check(c, what):
    if not c: raise AssertionError(what)
    print('  ok', what, flush=True)


def shut(page):   # 메뉴가 열려 있을 때만 Esc (이미지 작업실에서 메뉴 없이 Esc를 누르면 레이어 고르기가 풀려요)
    for _ in range(4):
        if not page.locator('.menu').count(): return
        page.keyboard.press('Escape'); page.wait_for_timeout(60)


def lines(page):
    """메뉴 줄의 메뉴를 하나씩 열고, 켜진 작은 메뉴(▸)도 펼쳐서 흐린 줄의 {(메뉴, 줄 이름): 까닭}을 모아요. 다 꺼진 작은 메뉴는 그 이름 줄의 까닭을 봐요"""
    out = {}
    for t in page.locator('.mb-item').all_inner_texts():
        page.click(f'.mb-item >> text="{t}"'); page.wait_for_selector('.menu'); page.wait_for_timeout(60)
        for a, b in page.evaluate("[...document.querySelectorAll('.menu:not(.menu-sub) > .menu-item:disabled')].map(b => [b.querySelector('.menu-label').textContent + (b.classList.contains('menu-more') ? ' ▸' : ''), b.title])"):
            out.setdefault((t, a), b)
        for s in page.locator('.menu:not(.menu-sub) > .menu-more:not(:disabled)').all():
            lab = s.inner_text().replace('▸', '').strip(); s.hover(); page.wait_for_timeout(120)
            for a, b in page.evaluate("(() => { const s = [...document.querySelectorAll('.menu-sub')].at(-1); return s ? [...s.querySelectorAll('.menu-item:disabled')].map(b => [b.querySelector('.menu-label').textContent, b.title]) : []; })()"):
                out.setdefault((t + ' > ' + lab, a), b)
        shut(page)
    return out


def all_why(page, tag):
    L = lines(page); no = [k for k, v in L.items() if not v]
    check(not no, f'{tag}: 흐린 줄 {len(L)}개 모두 마우스를 올리면 까닭이 보여요 {no[:6]}')
    return L


def why(L, label, menu=None):
    for (m, a), b in L.items():
        if a.startswith(label) and (menu is None or m.startswith(menu)): return b
    return None


def main():
    errs = []
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(30000)
        page.on('pageerror', lambda e: errs.append(str(e))); page.route('https://**', lambda r: r.abort())
        page.goto(URL); page.wait_for_function('window.__potato && __potato.image && __potato.video'); page.click('text="아니요"')

        print('57. 이미지 작업실: 그림 하나를 막 연 상태 (레이어가 골라져 있음)')
        page.keyboard.press('Alt+1'); page.wait_for_timeout(300); page.evaluate(PIC, '하나.png'); page.wait_for_timeout(700)
        check(page.evaluate("!!__potato.state.project.sel"), '그림을 열면 그 레이어가 골라져 있어요')
        L = all_why(page, '그림 하나')
        check('레이어가 하나뿐' in (why(L, '합치기 ▸') or ''), f"다 꺼진 '합치기 ▸'는 레이어가 하나뿐이라고 알려요 ({why(L, '합치기 ▸')})")
        check('대사가 적힌 말풍선·글자 레이어가 없어요' in (why(L, 'AI로 번역·다듬기') or ''), f"레이어를 골라도 'AI로 번역·다듬기…'는 대사가 든 레이어가 없다고 알려요 ({why(L, 'AI로 번역·다듬기')})")
        check(why(L, '숨긴 레이어 모두 보이기') == '숨긴 레이어가 없어요', "'숨긴 레이어 모두 보이기'는 숨긴 레이어가 없다고 알려요")
        check('하나뿐' in (why(L, '다른 그림판에도 넣기 ▸') or ''), "'다른 그림판에도 넣기 ▸'는 그림판이 하나뿐이라고 알려요")
        check('묶음에 들어 있지 않아요' in (why(L, '묶음 풀기') or ''), "'묶음 풀기'는 고른 레이어가 묶음에 없다고 알려요")
        check('고르기 도구로' in (why(L, '고른 곳만 보이기') or '') and '가림막이 없어요' in (why(L, '가림막 없애기') or ''), '가림막 줄은 고른 곳·가림막이 없다고 알려요')
        check('보정을 아직 바꾸지 않았어요' in (why(L, '보정 복사') or '') and '복사한 보정이 없어요' in (why(L, '보정 붙여넣기') or ''), '보정 줄은 바꾼 보정·복사한 보정이 없다고 알려요')
        check('AI가 레이어 위에 얹은 결과' in (why(L, '원래 레이어와 함께 움직이기') or ''), "'원래 레이어와 함께 움직이기'는 AI 결과 레이어를 고를 때 쓴다고 알려요")

        print('57. 그림 둘·말풍선·잠근 레이어')
        page.evaluate(PIC, '둘.png'); page.wait_for_timeout(700)
        L = all_why(page, '그림 둘')
        check('폴더' in (why(L, '이 레이어를 같은 폴더 그림판에') or ''), f"'같은 폴더 그림판에 넣기'는 폴더째 넣은 그림이 아니라고 알려요 ({why(L, '이 레이어를 같은 폴더 그림판에')})")
        page.evaluate("__potato.run('layer.addBubble')"); page.wait_for_timeout(500)
        L = all_why(page, '말풍선을 고른 상태')
        check("'말풍선 대사·틀 글 고치기'로" in (why(L, '글자 고치기') or ''), f"말풍선을 고르면 '글자 고치기'는 말풍선 쪽 명령을 알려 줘요 ({why(L, '글자 고치기')})")
        page.evaluate("(() => { const c = __potato.state.project.canvases.find(x => x.id === __potato.state.project.activeCanvas); __potato.image.pickLayer(c.layers[0].id); })()"); page.evaluate("__potato.run('layer.lock')"); page.wait_for_timeout(200)
        L = all_why(page, '잠근 바탕 레이어')
        check('잠겨 있어요' in (why(L, '보정 ▸') or '') and '잠겨 있어요' in (why(L, '뒤틀기') or ''), f"잠근 레이어를 고르면 다 꺼진 '보정 ▸'·'뒤틀기…'는 잠겨 있다고 알려요 ({why(L, '보정 ▸')})")
        check('맨 아래 레이어' in (why(L, '아래 레이어와 합치기') or ''), "맨 아래 레이어에서 '아래 레이어와 합치기'는 아래 레이어가 없다고 알려요")
        page.evaluate("__potato.run('layer.lock')")

        print('57. 영상 작업실: 장면 하나')
        page.keyboard.press('Alt+3'); page.wait_for_timeout(400)
        page.click('.media >> text="하나.png"'); page.click('.vid-bar >> text=고른 그림 넣기'); page.wait_for_timeout(600)
        check(page.locator('.vid-scene.on').count() == 1, '장면을 넣으면 그 장면이 골라져 있어요')
        L = all_why(page, '장면 하나를 고른 상태')
        check('소리 파일' in (why(L, '소리 ▸') or ''), f"다 꺼진 '소리 ▸'는 영상 장면·소리 파일을 넣으라고 알려요 ({why(L, '소리 ▸')})")
        page.evaluate("__potato.run('video.deselect')"); page.wait_for_timeout(200)
        L = all_why(page, '장면 하나, 안 고른 상태')
        dup = [why(L, '장면 복제', '편집'), why(L, '장면 복제', '장면')]
        check(all(d and '장면 줄에서 장면을 눌러 골라' in d for d in dup), f"'장면 복제'(편집·장면 메뉴)는 장면을 고르라고 알려요 {dup}")
        check(all('장면 줄에서 장면을' in (why(L, x) or '') for x in ('장면을 앞으로', '장면을 뒤로')) and why(L, '고르기 풀기'), "장면 더 ▸의 '장면을 앞으로·뒤로'·'고르기 풀기'에도 까닭이 있어요")
        page.keyboard.press('Control+k'); page.wait_for_selector('.pal-input'); page.keyboard.type('장면 복제'); page.wait_for_selector('.pal-item')
        t = page.get_attribute('.pal-item.on', 'title') or ''; check('장면을 눌러 골라' in t, f'명령 찾기 줄에도 같은 까닭이 붙어요 ({t})')
        page.keyboard.press('Enter'); page.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('장면 줄에서 장면을 눌러 골라'))")
        check(True, "명령 찾기에서 흐린 '장면 복제'를 고르면 알림으로 장면을 고르라고 알려요")
        page.keyboard.press('Escape'); page.wait_for_selector('.pal-dlg', state='detached')

        print('57. 자막·소리를 고른 상태')
        page.evaluate("__potato.run('video.addCap')"); page.wait_for_timeout(400)
        check(page.evaluate("(__potato.video.view().focus || {}).k") == 'cap', '자막을 넣으면 그 자막이 골라져 있어요')
        L = all_why(page, '자막을 고른 상태')
        check('자막·글자·효과·소리를 고른 동안' in (why(L, '장면 복제', '장면') or ''), f"자막을 고른 동안 '장면 복제'는 그 까닭을 알려요 ({why(L, '장면 복제', '장면')})")
        snd = (WAV, 'audio/wav', '조용한 소리.wav')
        page.evaluate("""async ([b, type, name]) => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); await __potato.video.addSounds([{ blob: new File([u], name, { type }), name }]); }""", list(snd))
        page.wait_for_function("(__potato.video.view().focus || {}).k === 'aud'")
        page.evaluate("__potato.run('video.deselect')"); page.wait_for_timeout(200)
        check(page.evaluate("!__potato.video.view().focus && !__potato.video.view().sel.length"), '고르기를 풀면 소리도 장면도 골라져 있지 않아요')
        L = all_why(page, '소리를 넣고 아무것도 안 고른 상태')
        check(all('소리 줄에서 소리를' in (why(L, x) or '') for x in ('고른 소리 끄기·켜기', '고른 소리 서서히 커지기', '고른 소리에서 박자 찾기')), "소리 ▸ 안의 '고른 소리 …' 줄은 소리 줄에서 소리를 고르라고 알려요")
        check('영상 장면이 없어요' in (why(L, '고른 영상 장면 소리') or ''), "'고른 영상 장면 소리 끄기·켜기'는 영상 장면이 없다고 알려요")
        page.keyboard.press('Alt+1'); page.wait_for_timeout(300)
        check(not errs, f'화면 오류 없음 {errs[:3]}')
        br.close()
    print('검수 57 (흐린 명령의 까닭: 그림 하나 연 상태·장면 하나 있는 상태) 시험 통과')


if __name__ == '__main__':
    try: main()
    except Exception as e: print('실패:', e); sys.exit(1)
