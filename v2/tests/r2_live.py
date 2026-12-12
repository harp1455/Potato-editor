"""실제 R2 시험용 버킷으로 하는 통합 시험 (가짜 R2 시험인 r2.py·r2b.py와 따로예요). 손으로만 돌려요. npm test에는 없어요.

  R2_TEST_ACCOUNT=…  R2_TEST_BUCKET=…  R2_TEST_KEY_ID=…  R2_TEST_SECRET=…  [R2_TEST_ENDPOINT=…]  python3 -I tests/r2_live.py

안전장치: 버킷 이름에 test·시험·sandbox·tmp 가운데 하나가 들어 있어야만 돌아요 (운영 버킷 금지).
  `pote-itest-<시각>/` 아래에만 쓰고, 끝나면 그 아래를 지워요. 다른 경로는 읽지도 쓰지도 않아요. 키는 출력하지 않아요."""
import os, re, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = (Path(__file__).resolve().parents[2] / 'dist/v2/index.html').as_uri()
E = {k: os.environ.get('R2_TEST_' + k, '') for k in ('ACCOUNT', 'BUCKET', 'KEY_ID', 'SECRET', 'ENDPOINT')}
RUN = """async ([cfg, root]) => { const A = __potato.r2.api, D = __potato.r2.deploy, c = A.r2Client({ account: cfg.ACCOUNT, bucket: cfg.BUCKET, endpoint: cfg.ENDPOINT }, { ak: cfg.KEY_ID, sk: cfg.SECRET }), out = [];
  const ok = (v, t) => { out.push((v ? 'ok ' : 'FAIL ') + t); if (!v) throw new Error(t + ' | ' + out.join(' / ')); };
  const png = async col => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 64, 64); return new Promise(r => cv.toBlob(r, 'image/png')); };
  try {
    await c.test(); ok(true, '연결 시험');
    const src = root + 'DH/', a = await png('#c33'), b = await png('#3c3');
    const p1 = await c.put(src + '01.png', a, { meta: { code: 'S01' }, cache: 'public, max-age=60' }); ok(!!p1.etag, '올리기와 ETag');
    await c.put(src + "한 글/그림 (2)'.png", b, {}); await c.put(src + 'note.txt', new Blob(['hi'], { type: 'text/plain' }), {});
    const l = await c.list({ prefix: src }); ok(l.items.length === 2 && l.folders.length === 1, '목록: 파일 2, 폴더 1');
    const all = await c.listAll(src); ok(all.length === 3, '하위 폴더까지 목록 3');
    const pg = await c.list({ prefix: src, deep: true, max: 2 }); ok(pg.items.length === 2 && !!pg.next && (await c.list({ prefix: src, deep: true, max: 2, token: pg.next })).items.length === 1, '쪽 넘기기');
    const g = await c.get(src + '01.png'); ok(g.blob.size === a.size && g.meta.code === 'S01' && g.etag === p1.etag, '받기: 크기·덧붙인 값·ETag');
    const hd = await c.head(src + '01.png'); ok(hd && hd.size === a.size && /max-age=60/.test(hd.cache), '정보 보기');
    ok(await c.head(src + 'none.png') === null, '없는 파일');
    let k = ''; try { await c.put(src + '01.png', b, { ifNone: true }); } catch (e) { k = e.kind; } ok(k === 'exists', '같은 이름이 있으면 올리지 않기');
    k = ''; try { await c.put(src + '01.png', b, { ifMatch: 'ffffffffffffffffffffffffffffffff' }); } catch (e) { k = e.kind; } ok(k === 'changed', '그사이 바뀌었으면 올리지 않기');
    k = ''; try { await c.copy(src + '01.png', root + 'x.png', { ifMatch: 'ffffffffffffffffffffffffffffffff' }); } catch (e) { k = e.kind; } ok(k === 'changed', '원본이 바뀌었으면 복사하지 않기');
    const dst = await D.freeTarget(c, src); ok(dst === root + 'DH2/', '다음 빈 번호 ' + dst);
    const rows = D.planDeploy({ src, dst, objects: all, edited: new Map([[src + '01.png', { make: async () => b, sig: 'x' }]]) });
    const n = await D.runDeploy(c, rows, { src }); ok(n.ok === 3 && !n.fail, '새 폴더로 배포 3개');
    const v = await D.verifyDeploy(c, { src, dst, rows }); ok(!v.missing.length && v.dst === 3, '원본과 대상 맞춰 보기');
    const o1 = await c.get(dst + '01.png'), o2 = await c.get(dst + "한 글/그림 (2)'.png"); ok(o1.blob.size === b.size && o1.meta.code === 'S01' && o2.blob.size === b.size && o2.etag === all.find(x => x.key.endsWith(".png") && x.key.includes('한 글')).etag, '처리본은 새 내용+원래 정보, 복사본은 그대로');
    const after = await c.listAll(src); ok(after.length === 3 && after.every(x => all.find(y => y.key === x.key).etag === x.etag), '원본 폴더는 그대로');
    const bad = A.r2Client({ account: cfg.ACCOUNT, bucket: cfg.BUCKET, endpoint: cfg.ENDPOINT }, { ak: cfg.KEY_ID, sk: 'wrong' + cfg.SECRET.slice(5) }, { tries: 1 });
    k = ''; let msg = ''; try { await bad.test(); } catch (e) { k = e.kind; msg = e.message + JSON.stringify(e); } ok(k === 'auth' && !msg.includes(cfg.SECRET) && !msg.includes(cfg.KEY_ID), '틀린 키는 권한 오류, 오류 글에 키 없음');
  } finally { try { for (const o of await c.listAll(root)) await c.del(o.key); out.push('ok 뒷정리'); } catch (e) { out.push('FAIL 뒷정리: ' + root + ' 아래를 직접 지워 주세요'); } }
  return out; }"""


def main():
    miss = [k for k in ('ACCOUNT', 'BUCKET', 'KEY_ID', 'SECRET') if not E[k] and not (k == 'ACCOUNT' and E['ENDPOINT'])]
    if miss: print('건너뜀: 환경 변수가 없어요:', ', '.join('R2_TEST_' + k for k in miss)); return 0
    if not re.search(r'test|시험|sandbox|tmp', E['BUCKET'], re.I): print('멈춤: 버킷 이름에 test·시험·sandbox·tmp가 없어요. 운영 버킷에서는 돌리지 않아요.'); return 1
    root = f'pote-itest-{int(time.time())}/'
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel='chrome', args=['--disable-web-security']); page = br.new_page(); page.set_default_timeout(180000)   # 시험 버킷에 CORS가 없어도 돌게
        page.goto(URL); page.wait_for_function('window.__potato && __potato.r2'); page.click('text="아니요"')
        try: out = page.evaluate(RUN, [E, root])
        except Exception as e: print('실패:', str(e).replace(E['SECRET'], '***').replace(E['KEY_ID'], '***')[:1500]); br.close(); return 1
        br.close()
    for line in out: print(' ', line)
    print('실제 R2 통합 시험 통과' if not any(x.startswith('FAIL') for x in out) else '실패가 있어요'); return 0 if not any(x.startswith('FAIL') for x in out) else 1


if __name__ == '__main__': sys.exit(main())
