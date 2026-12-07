# Training Studio 학습 데이터 모음(목록·검수 화면)과 내보내기 창 시험 (팩 없이, 흉내 낸 AI)
#   - 통계(상태·나누기·관절 묶음·저장 공간), 거르기(상태·나누기·문제), 한꺼번에 확정하는 단추는 없음
#   - 비슷한 그림 묶음 보기 → '다른 그림이에요', 한꺼번에 제외(까닭 필수)·검수중으로 되돌리기·지우기
#   - 그림을 누르면 정답 고치기 창 → 닫으면 모음으로, 내보내기 창: 문제 알림(한국어) → ZIP 이름·폴더 구조, 형식 기억, 사용법·명령 찾기
#   python3 -I tests/tslist.py
import io, json, os, re, sys, tempfile, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tsfake import png_bytes, start, MAKER
from playwright.sync_api import sync_playwright

P = lambda page, js, arg=None: page.evaluate(js, arg) if arg is not None else page.evaluate(js)
D = tempfile.mkdtemp(); PIC = os.path.join(D, 'blank.png'); open(PIC, 'wb').write(png_bytes(64, 64, lambda x, y: (255, 255, 255, 255)))
GET = "id => __potato.ts.data.get(id)"
LIST = '.ts-list-dlg'
items = lambda page: page.locator(LIST + ' .ts-item').count()
def wait_toast(page, text, ms=8000): page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=text, timeout=ms)
def filt(page, label, value): page.locator(f'{LIST} select[aria-label="{label}"]').select_option(value); page.wait_for_timeout(250)
def pick(page, sid): page.locator(f'{LIST} .ts-item[data-id="{sid}"] .tsl-pick').check()
def open_list(page):
    page.click('.char-room >> text=학습 데이터 모음…'); page.wait_for_selector(LIST + ' .tsl-stats >> text=샘플'); page.wait_for_timeout(200)

with sync_playwright() as pw:
    br, page, errs = start(pw, [PIC]); P(page, MAKER)
    S1 = P(page, "TSMK(1)"); S1b = P(page, "TSMK(1, { tweak: true })"); S2, S3, U = [P(page, "s => TSMK(s)", k) for k in (2, 3, 4)]
    for i in (S1, S2): P(page, "id => TSGT(id, s => { s.persons[0].gt.kpGroups.body = 'checked'; s.persons[0].gt.kpGroups.foot = 'na'; s.review.checks = { count: true }; })", i); P(page, "id => TSOK(id)", i)
    P(page, "id => TSGT(id, s => { s.errors.push({ code: 'rig.weight', stage: 'rig', pid: 'p1', auto: false }); })", S3)
    P(page, "id => TSGT(id, s => {})", S1b)
    sp1, sp2 = P(page, GET, S1)['split']['set'], P(page, GET, S2)['split']['set']

    # ---- 1) 모음 열기: 통계·저장 공간 ----
    P(page, "__potato.emit()"); page.keyboard.press('Alt+4'); page.wait_for_selector('.char-room >> text=AI 정답 고치기 (학습 데이터)')
    open_list(page)
    st = page.locator(LIST + ' .tsl-stats').inner_text()
    assert '샘플 5개' in st and '확정 2' in st and '검수중 2' in st and '미검수 1' in st and '제외 0' in st, st
    ko = {'train': '학습용', 'val': '검증용', 'test': '시험용'}
    for sp in ('train', 'val', 'test'): assert f"{ko[sp]} {[sp1, sp2].count(sp)}" in st, st
    assert '사람 2명' in st and '몸 2/2명' in st and '얼굴 0/2명' in st and '저장 공간' in st, st
    assert items(page) == 5
    # 확정은 한꺼번에 하지 않아요
    bulk = page.locator(LIST + ' .tsl-bulk').inner_text(); assert '확정' not in bulk and '제외하기' in bulk and '검수중으로 되돌리기' in bulk, bulk
    assert '샘플마다 열어서 보고' in page.locator(LIST).inner_text()

    # ---- 2) 거르기 ----
    filt(page, '상태로 거르기', 'confirmed'); assert items(page) == 2
    filt(page, '나누기로 거르기', sp1); assert items(page) == [sp1, sp2].count(sp1)
    filt(page, '상태로 거르기', ''); filt(page, '나누기로 거르기', 'none'); assert items(page) == 3
    filt(page, '나누기로 거르기', '')
    filt(page, '문제로 거르기', 'dup'); assert items(page) == 2 and sorted(page.locator(LIST + ' .ts-item').evaluate_all("es => es.map(e => e.dataset.id)")) == sorted([S1, S1b])
    filt(page, '문제로 거르기', 'err:rig.weight'); assert items(page) == 1
    filt(page, '문제로 거르기', 'warn'); assert items(page) == 0   # 확정한 두 개는 문제 없음
    filt(page, '문제로 거르기', '')
    assert page.locator(f'{LIST} .ts-item[data-id="{S3}"] .tsl-err').inner_text() == '오류 1'

    # ---- 3) 비슷한 그림 묶음 → '다른 그림이에요' ----
    page.click(f'{LIST} .ts-item[data-id="{S1}"] .tsl-dup'); page.wait_for_selector('.tsl-dup-dlg .tsl-dup')
    assert page.locator('.tsl-dup-dlg .tsl-dup').count() == 2 and '거의 같음' in page.locator('.tsl-dup-dlg').inner_text()
    page.click('.tsl-dup-dlg button:has-text("다른 그림이에요")'); wait_toast(page, '다른 그림으로 표시했어요')
    page.wait_for_timeout(300); filt(page, '문제로 거르기', 'dup'); assert items(page) == 0; filt(page, '문제로 거르기', '')
    d1b = P(page, GET, S1b)['dup']; assert d1b['group'] == S1b and d1b['notDup'] == [S1] and d1b['near'] == []

    # ---- 4) 한꺼번에: 제외(까닭 필수) → 검수중으로 되돌리기 → 지우기 ----
    pick(page, S3); pick(page, U); assert '2개 골랐어요' in page.locator(LIST + ' .tsl-sel').inner_text()
    page.click(LIST + ' >> text=제외하기…'); page.wait_for_selector('.dlg >> text=제외하는 까닭'); page.click('.dlg-foot >> text=제외하기'); page.wait_for_timeout(300)
    assert P(page, GET, S3)['review']['status'] == 'in_review' and P(page, GET, U)['review']['status'] == 'unreviewed'   # 까닭 없이는 안 돼요
    page.click(LIST + ' >> text=제외하기…'); page.fill('.dlg input.text', '시험 그림이에요'); page.click('.dlg-foot >> text=제외하기'); wait_toast(page, '2개를 학습에서 뺐어요')
    s3 = P(page, GET, S3); assert s3['review']['status'] == 'excluded' and s3['review']['excludeWhy'] == '시험 그림이에요' and P(page, GET, U)['review']['status'] == 'excluded'
    page.wait_for_timeout(200); assert '제외 2' in page.locator(LIST + ' .tsl-stats').inner_text()
    pick(page, S1); pick(page, S3); page.click(LIST + ' >> text=검수중으로 되돌리기'); wait_toast(page, '2개를 검수중으로 되돌렸어요')
    s1 = P(page, GET, S1); assert s1['review']['status'] == 'in_review' and s1['split']['set'] == sp1 and s1['split']['locked'] and P(page, GET, S3)['review']['status'] == 'in_review'
    pick(page, U); page.click(LIST + ' >> text=지우기…'); page.click('.dlg-foot >> text=지우기'); wait_toast(page, '1개를 지웠어요')
    assert P(page, GET, U) is None and items(page) == 4

    # ---- 5) 그림 누르면 정답 고치기 창 → 닫으면 모음으로 ----
    page.click(f'{LIST} .ts-item[data-id="{S2}"] .ts-open'); page.wait_for_function("window.__tsDbg && window.__tsDbg.S.s && window.__tsDbg.S.s.id === '%s'" % S2)
    assert page.locator(LIST).count() == 0 and P(page, "window.__tsDbg.S.ids.length") == 4
    page.keyboard.press('Escape'); page.wait_for_selector('.ts-dlg', state='detached'); page.wait_for_selector(LIST + ' .ts-item')

    # ---- 6) 내보내기 창: 문제 알림 → ZIP ----
    page.click(f'{LIST} .dlg-foot >> text=내보내기…'); page.wait_for_selector('.tsl-export-dlg')
    tx = page.locator('.tsl-export-dlg').inner_text()
    assert '확정한 샘플 1장' in tx and '확정하지 않은 샘플 3개' in tx and '제외한 샘플' not in tx and '얼굴·왼손·오른손 점은' in tx and ('검증용(val)' in tx or sp2 == 'val'), tx
    with page.expect_download() as dl: page.click('.tsl-export-dlg .dlg-foot >> text=ZIP으로 받기')
    name = dl.value.suggested_filename; assert re.match(r'^리깅학습자료-\d{8}-\d{6}\.zip$', name), name
    wait_toast(page, '학습 자료를 ZIP으로 만들었어요: 그림 1장')
    z = zipfile.ZipFile(dl.value.path()); names = z.namelist(); stamp = name[len('리깅학습자료-'):-4]
    KIT = ['학습하기.bat', 'train.py', 'potato_pose.py', 'export_onnx.py', 'bench.py', '코랩에서-학습하기.ipynb', '읽어보기-학습도구.txt']   # 학습 도구도 맨 위 폴더에
    assert sorted(n for n in names if not n.startswith(f'감자리깅학습/data-{stamp}/')) == sorted('감자리깅학습/' + k for k in KIT), names[:10]
    bat = z.read('감자리깅학습/학습하기.bat'); assert b'\r\n' in bat and b'\n' not in bat.replace(b'\r\n', b'') and not bat.startswith(b'\xef\xbb\xbf') and b'chcp 65001' in bat
    assert z.read('감자리깅학습/읽어보기-학습도구.txt').startswith(b'\xef\xbb\xbf') and json.loads(z.read('감자리깅학습/코랩에서-학습하기.ipynb'))['nbformat'] == 4
    names = [n for n in names if n.startswith(f'감자리깅학습/data-{stamp}/')]
    pre = f'감자리깅학습/data-{stamp}/'; assert all(n.startswith(pre) for n in names), names[:3]
    rel = {n[len(pre):] for n in names}
    for f in [f'images/{sp2}/{S2}.png', 'coco/instances_train.json', 'coco/instances_val.json', 'coco/instances_test.json', 'coco/parts_train.json', 'coco/person_keypoints_val.json', 'coco/coco_wholebody_test.json',
              f'yolo-seg/person/labels/{sp2}/{S2}.txt', 'yolo-seg/parts/data.yaml', 'yolo-det/eye/data.yaml', 'kp133.json', 'parts-v1.json', 'info.json', 'engine-issues.json', '읽어보기.txt']:
        assert f in rel, f
    assert not any('/images/' in n for n in rel if n.startswith('yolo-'))   # 기본: 그림은 images/ 한 곳에만
    assert not any(n.startswith('coco/amodal') for n in rel) and not any(S1 in n or S3 in n for n in rel)
    info = json.loads(z.read(pre + 'info.json')); assert [x['id'] for x in info['samples']] == [S2]
    iss = json.loads(z.read(pre + 'engine-issues.json'))['items']; assert [(x['id'], x['code']) for x in iss] == [(S3, 'rig.weight')]
    ex = P(page, "k => __potato.ts.data.metaGet(k)", 'exports:' + stamp); assert ex['datasetHash'] == info['datasetHash'] and ex['how'] == 'zip'

    # ---- 7) 형식 기억 (JPG, YOLO 그림 사본 넣기) · 명령 찾기 ----
    page.keyboard.press('Control+k'); page.fill('.pal-input', '학습 데이터 내보내기'); page.wait_for_timeout(200)
    assert '학습 데이터 내보내기 (COCO·YOLO)…' in page.locator('.pal-list').inner_text(); page.keyboard.press('Enter'); page.wait_for_selector('.tsl-export-dlg')
    page.locator('.tsl-export-dlg select[aria-label="그림 형식"]').select_option('jpg'); page.locator('.tsl-export-dlg >> text=YOLO 폴더마다 그림 사본 넣기').click()
    assert P(page, "__potato.settings.get('tsExport3')") == {'fmt': 'jpg', 'yoloImages': True}
    with page.expect_download() as dl2: page.click('.tsl-export-dlg .dlg-foot >> text=ZIP으로 받기')
    n2 = zipfile.ZipFile(dl2.value.path()).namelist(); assert any(n.endswith(f'images/{sp2}/{S2}.jpg') for n in n2) and any(n.endswith(f'/yolo-seg/person/images/{sp2}/{S2}.jpg') for n in n2)
    # 확정이 없으면 내보내지 않아요
    P(page, "id => __potato.ts.data.setStatus(id, 'in_review')", S2)
    P(page, "__potato.ts.list.exportDialog()"); page.wait_for_selector('.tsl-export-dlg >> text=내보낼 확정 샘플이 없어요')
    page.click('.tsl-export-dlg .dlg-foot >> text=ZIP으로 받기'); wait_toast(page, '내보낼 확정 샘플이 없어요'); assert page.locator('.tsl-export-dlg').count() == 1
    page.keyboard.press('Escape')

    # ---- 8) 사용법 ----
    help_ = P(page, "__potato.keys.help()")
    assert any(r[0] == '학습 데이터 모음과 내보내기' for r in help_[0][1])
    sec = [s for s in help_ if s[0] == 'Training Studio (학습 데이터 만들기)'][0][1]; titles = [r[0] for r in sec]
    assert all(t in titles for t in ['학습 데이터 모음', '한꺼번에 하기', '비슷한 그림', '나누기 (학습·검증·시험)', '내보내기', '무엇이 들어가나요']), titles
    assert all(r[1].rstrip().endswith(('요.', '요', '요)', '요).')) for r in sec), [r[1][-8:] for r in sec]
    assert not errs, errs
    br.close()
print('통과')
