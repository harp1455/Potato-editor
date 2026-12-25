"""자동 백업: 폴더를 정하면 하루 한 번 바뀐 작업만 ZIP으로 남기고, 작업마다 최근 몇 개만 둬요. 브라우저 폴더와 설치판(Tauri) 파일 길 둘 다 메모리 속 가짜 폴더로 시험해요.
백업한 ZIP은 실제로 다시 들여와서 그림까지 살아나는지 봐요. 지우는 것은 자동 백업이 만든 파일뿐이어야 해요."""
import base64, io, os
from playwright.sync_api import sync_playwright
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
P = lambda page, js, a=None: page.evaluate(js, a)
SUB = '포테 자동 백업'
# 브라우저가 준 폴더 흉내: FS = 경로 → 내용. FULL이면 쓰다가 실패해요 (디스크가 꽉 참)
WEB = """(() => { window.FS = {}; window.DIRS = {}; window.PERM = 'granted'; window.FULL = false; window.PICKS = 0;
  const dir = path => ({ kind: 'directory', name: path.split('/').pop(),
    async getDirectoryHandle(n, o) { const p = path + '/' + n; if (!DIRS[p]) { if (!(o && o.create)) throw new DOMException('없어요', 'NotFoundError'); DIRS[p] = 1; } return dir(p); },
    async getFileHandle(n, o) { const p = path + '/' + n; if (!(p in FS)) { if (!(o && o.create)) throw new DOMException('없어요', 'NotFoundError'); FS[p] = null; }
      return { kind: 'file', name: n, async createWritable() { const parts = []; return { async write(b) { if (FULL) throw new DOMException('꽉 찼어요', 'QuotaExceededError'); parts.push(b); }, async close() { FS[p] = new Uint8Array(await new Blob(parts).arrayBuffer()); } }; } }; },
    async *entries() { for (const k of Object.keys(FS)) if (k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/')) yield [k.slice(path.length + 1), { kind: 'file' }]; },
    async removeEntry(n) { if (!(path + '/' + n in FS)) throw new DOMException('없어요', 'NotFoundError'); delete FS[path + '/' + n]; },
    async queryPermission() { return PERM; }, async requestPermission() { PERM = 'granted'; return PERM; } });
  window.showDirectoryPicker = async () => { PICKS++; return dir('외장'); }; })()"""
APP = r"""(() => { const disk = window.DISK = new Map(), dirs = new Set(['D:\\백업']);
  const fs = { async exists(p) { return disk.has(p) || dirs.has(p); }, async mkdir(p) { dirs.add(p); }, async stat(p) { return { size: disk.get(p).length }; },
    async writeFile(p, u, o) { const was = o && o.append ? disk.get(p) : new Uint8Array(); const n = new Uint8Array(was.length + u.length); n.set(was); n.set(u, was.length); disk.set(p, n); },
    async rename(a, b) { disk.set(b, disk.get(a)); disk.delete(a); }, async remove(p) { if (!disk.delete(p)) throw new Error('없음'); },
    async readDir(p) { return [...disk.keys()].filter(k => k.startsWith(p + '\\') && !k.slice(p.length + 1).includes('\\')).map(k => ({ name: k.slice(p.length + 1), isFile: true })); } };
  window.__TAURI__ = { fs, path: { join: async (...a) => a.join('\\') }, dialog: { open: async () => 'D:\\백업', save: async () => null } }; })()"""


def ok(c, what):
    assert c, what
    print('  ok', what)


def png(rgb): b = io.BytesIO(); Image.new('RGB', (80, 60), rgb).save(b, 'PNG'); return base64.b64encode(b.getvalue()).decode()


ADD = """async ([name, b64]) => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), S = __potato.store; await S.addMedia(new File([u], name, { type: 'image/png' })); S.commit('시험: 그림'); await S.saveSure(); }"""
DAY = 864e5
SETZ = lambda f: f.endswith('[settings].zip') or f.endswith('[czmodels].zip')   # 설정·내 흰칠 모델 ZIP (작업 ZIP과 따로 세요)
files = lambda page: sorted(f for f in P(page, "Object.keys(FS)") if not SETZ(f))   # 0바이트로 남은 파일도 세요
sets = lambda page: sorted(f for f in P(page, "Object.keys(FS)") if SETZ(f))
run = lambda page, day=0, **o: P(page, "([t, o]) => __potato.autoBackup.tick({ now: t, ...o })", [NOW + day * DAY, o])
wait_toast = lambda page, t: page.wait_for_function("t => [...document.querySelectorAll('.toast')].some(e => e.textContent.includes(t))", arg=t)

with sync_playwright() as pw:
    br = pw.chromium.launch(channel='chrome'); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page(); page.set_default_timeout(15000); errs = []
    page.on('pageerror', lambda e: errs.append(str(e))); page.route('https://**', lambda r: r.abort())
    ctx.add_init_script("window.__persist = 0; if (navigator.storage) navigator.storage.persist = async () => { window.__persist++; return true; };")
    page.goto(PAGE); page.click('text="아니요"'); page.wait_for_function("window.__potato && __potato.autoBackup && __potato.store"); P(page, WEB)
    NOW = P(page, "+new Date(2027, 0, 5, 10, 30)")

    print('1. 폴더를 정하기 전')
    ok(run(page) == 'off' and not files(page), '폴더를 정하기 전에는 아무것도 쓰지 않아요')
    ok(P(page, "__persist") == 0, '빈 작업일 때는 저장 공간 보호를 부탁하지 않아요')
    P(page, ADD, ['가.png', png((200, 40, 40))]); P(page, "__potato.store.renameProject(__potato.state.project.id, '우리 집: 1/2')"); P(page, "__potato.store.saveSure()")
    page.wait_for_function("__persist === 1"); ok(True, '작업이 생기면 저장 공간 보호를 한 번 부탁해요')
    run(page); wait_toast(page, '자동으로 백업할 폴더'); ok(True, '작업이 있는데 폴더를 안 정했으면 정하라고 알려요')
    P(page, "document.querySelectorAll('.toast').forEach(t => t.remove())"); run(page, 1); page.wait_for_timeout(200)
    ok(not P(page, "document.querySelectorAll('.toast').length"), '날마다 조르지는 않아요')

    print('2. 설정 창에서 폴더 정하고 백업')
    P(page, "__potato.run('file.autoBackup')"); page.wait_for_selector('.set-pane [data-act="abPick"]'); page.click('.set-pane [data-act="abPick"]')
    page.wait_for_function("document.querySelector('.set-pane [data-k=abDir]').textContent === '외장'"); page.click('.dlg-foot >> text=닫기')
    pid = P(page, "__potato.state.project.id")
    ok(run(page) == 'done', '폴더를 정하면 백업해요')
    f1 = files(page); ok(f1 == [f'외장/{SUB}/우리 집_ 1_2 2027-01-05 1030 [{pid}].zip'], f'작업 이름과 때가 든 ZIP 하나가 생겨요 {f1}')
    ok(run(page) == 'wait' and files(page) == f1, '같은 날에는 다시 하지 않아요')
    ok(sets(page) == [f'외장/{SUB}/포테 설정 2027-01-05 1030 [settings].zip'], f'설정·이미지 코드 표는 포테 설정 ZIP 하나로 따로 남겨요 (넣은 내 흰칠 모델이 없으면 모델 ZIP은 없어요) {sets(page)}')
    ok(run(page, 1) == 'done' and files(page) == f1 and len(sets(page)) == 1, '다음 날이어도 바뀐 것이 없으면 새로 만들지 않아요 (설정 ZIP도)')

    print('3. 최근 몇 개만 남기기')
    P(page, "p => { FS[p + '/내가 넣은 파일.zip'] = new Uint8Array([1]); FS[p + '/다른 작업 2020-01-01 0000 [pzzzzzzzzzz].zip'] = new Uint8Array([1]); FS[p + '/우리 집 최종 [백업].zip'] = new Uint8Array([1]); }", f'외장/{SUB}')
    for d in range(2, 6): P(page, ADD, [f'{d}.png', png((d * 30, 90, 40))]); assert run(page, d) == 'done'
    mine = [f for f in files(page) if f.endswith(f'[{pid}].zip')]
    ok([f.split(' ')[-3] for f in mine] == ['2027-01-08', '2027-01-09', '2027-01-10'], f'작업마다 최근 3개만 남겨요 {mine}')
    ok(len([f for f in files(page) if f not in mine]) == 3, '내가 넣은 파일과 다른 작업의 백업은 지우지 않아요')

    print('4. 실패했을 때')
    P(page, ADD, ['6.png', png((10, 10, 200))]); P(page, "window.FULL = true"); before = files(page)
    ok(run(page, 6) == 'fail' and files(page) == before, '쓰지 못하면 예전 백업을 그대로 둬요'); wait_toast(page, '자동 백업을 하지 못했어요')
    P(page, "window.FULL = false"); ok(run(page, 6) == 'wait', '바로 다시 하지는 않고 잠시 기다려요')
    ok(P(page, "t => __potato.autoBackup.tick({ now: t })", NOW + 6 * DAY + 2 * 36e5) == 'done', '한 시간 뒤에는 그날 안에 다시 해요')
    P(page, "window.PERM = 'prompt'; document.querySelectorAll('.toast').forEach(t => t.remove())"); P(page, ADD, ['7.png', png((10, 200, 200))])
    ok(run(page, 7) == 'perm', '브라우저가 폴더 허락을 다시 받아야 하면 쓰지 않아요'); wait_toast(page, '폴더를 다시 허락')
    page.click('.toast-act'); wait_toast(page, '작업 1개를 백업했어요'); got = [f for f in files(page) if f.endswith(f'[{pid}].zip')]; ok(P(page, "PERM") == 'granted' and len(got) == 3, f'알림에서 바로 허락하면 이어서 백업해요 {got}')

    print('5. 백업으로 되살리기')
    n = P(page, "__potato.state.project.media.length"); last = got[0]   # 방금 손으로 한 백업 (PC 시계는 시험 날짜보다 앞이에요)
    r = P(page, """async f => { const B = __potato.backup, info = await B.readBackup(new File([FS[f]], 'x.zip')), r = await B.restoreBackup(info, 'copy'), S = __potato.store; await S.openProject(r.ids[0]);
        const m = __potato.state.project.media, b = await S.mediaBlob(m[0].id), bmp = await createImageBitmap(b); return { copied: r.copied, n: m.length, w: bmp.width, name: __potato.state.project.name }; }""", last)
    ok(r['copied'] == 1 and r['n'] == n and r['w'] == 80 and r['name'].startswith('우리 집: 1/2'), f'자동 백업한 ZIP으로 그림까지 되살아나요 {r}')

    print('6. 설치판: 파일로 바로')
    P(page, APP); P(page, "__potato.settings.set('autoBackup', null)"); P(page, "__potato.run('file.autoBackup')"); page.click('.set-pane [data-act="abPick"]')
    page.wait_for_function("document.querySelector('.set-pane [data-k=abDir]').textContent.includes('백업')"); page.click('.set-pane [data-act="abNow"]')
    page.wait_for_function("DISK.size >= 2"); wait_toast(page, '백업했어요'); names = [x for x in P(page, "[...DISK.keys()]") if not SETZ(x)]
    ok(len(names) == 2 and all(x.startswith(f'D:\\백업\\{SUB}\\') and x.endswith('].zip') for x in names), f"'지금 백업하기'로 두 작업 모두 백업하고, 쓰다 만 파일은 남기지 않아요 {names}")
    ok('마지막 백업' in page.inner_text('.set-pane'), '설정 창에 마지막 백업한 때가 보여요')
    page.uncheck('.set-pane [data-k="abOn"]'); ok(run(page, 40) == 'off', '끄면 하지 않아요')
    ok(not errs, f'화면 오류 없음 {errs[:2]}'); br.close()
print('자동 백업 시험 통과')
