# Training Studio 시험이 같이 쓰는 것: 만든 그림(사람 모양), 흉내 낸 AI 일꾼, 팩 넣은 척, 열기
#   tests/tsdata.py, tests/tstudio.py가 가져다 써요 (혼자 돌리는 시험이 아니에요)
import os, struct, zlib
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = 'file://' + os.path.join(HERE, '..', '..', 'dist', 'v2', 'index.html')
chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))


def png_bytes(w, h, f, text=False):
    rows = b''.join(b'\x00' + b''.join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    extra = chunk(b'tEXt', b'Software\x00NovelAI') + chunk(b'tEXt', b'Comment\x00{"prompt": "secret prompt"}') if text else b''
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + extra + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


def png_chunks(b):
    assert b[:8] == b'\x89PNG\r\n\x1a\n'; i, out = 8, []
    while i < len(b):
        n = struct.unpack('>I', b[i:i + 4])[0]; out.append((b[i + 4:i + 8], b[i + 8:i + 8 + n])); i += 12 + n
    return out


# 흰 바탕에 서 있는 사람 하나 (머리·몸통·팔·다리). shift = 옆으로 옮기기 (다른 그림 만들기)
def figure(x, y, shift=0):
    x -= shift
    if (x - 160) ** 2 + (y - 90) ** 2 <= 35 ** 2: return (240, 200, 170, 255)
    if 120 <= x < 200 and 125 <= y < 250: return (60, 90, 200, 255)
    if (95 <= x < 120 or 200 <= x < 225) and 130 <= y < 230: return (230, 190, 160, 255)
    if (130 <= x < 155 or 165 <= x < 190) and 250 <= y < 370: return (40, 40, 60, 255)
    return (255, 255, 255, 255)


# 흉내 낸 AI 일꾼: 인물 윤곽(isnet) = 흰색이 아닌 곳, 사람 찾기 = 그 상자 하나, 눈 찾기 = 상자 위쪽 가운데,
# 뼈대(pose) = 서 있는 사람 133점 (몸 0.9, 나머지 낮게), 윤곽 AI(SAM)는 TSF.sam이 참일 때만 (누른 점 둘레 원)
FAKE = r"""(() => { window.TSF = { calls: [], sam: false, r: 18 };
  const BODY = [[0.5, 0.18], [0.53, 0.16], [0.47, 0.16], [0.56, 0.17], [0.44, 0.17], [0.62, 0.3], [0.38, 0.3], [0.68, 0.45], [0.32, 0.45], [0.7, 0.58], [0.3, 0.58], [0.57, 0.58], [0.43, 0.58], [0.58, 0.73], [0.42, 0.73], [0.58, 0.88], [0.42, 0.88]];
  const ink = (r, g, b) => (r < 0.9 || g < 0.9 || b < 0.9) && r + g + b > 0.05 && !(Math.abs(r - 0.447) < 0.01 && Math.abs(g - 0.447) < 0.01 && Math.abs(b - 0.447) < 0.01);
  __potato.ai.aiFake(async m => {
    if (m.t === 'init') return { ep: 'wasm', threads: 1 };
    if (m.t === 'load') { TSF.calls.push('load:' + m.key); return { ep: 'wasm' }; }
    TSF.calls.push(m.t + ':' + m.key);
    if (m.t === 'run' && m.key === 'isnet') { const S = m.dims[2], n = S * S, o = new Float32Array(n), d = m.data; for (let i = 0; i < n; i++) o[i] = ink(d[i], d[n + i], d[2 * n + i]) ? 1 : 0; return { data: o, dims: [1, 1, S, S] }; }
    if (m.t === 'run' && (m.key === 'person' || m.key === 'eye')) {
      const h = m.dims[2], w = m.dims[3], n = w * h, d = m.data; let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (ink(d[i], d[n + i], d[2 * n + i])) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
      if (x1 < 0) return { data: new Float32Array(0), dims: [1, 5, 0] };
      const o = m.key === 'person' ? [(x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, 0.9] : [(x0 + x1) / 2, y0 + (y1 - y0) * 0.25, (x1 - x0) * 0.12, (y1 - y0) * 0.06, 0.8];
      return { data: Float32Array.from(o), dims: [1, 5, 1] };
    }
    if (m.t === 'run2' && m.key === 'pose') {
      const X = new Float32Array(133 * 576), Y = new Float32Array(133 * 768);
      for (let k = 0; k < 133; k++) { const b = k < 17 ? BODY[k] : k < 23 ? BODY[15 + ((k - 17) / 3 | 0)] : k < 91 ? [0.5 + ((k % 9) - 4) * 0.01, 0.18 + ((k / 9 | 0) % 5) * 0.008] : k < 112 ? [0.7, 0.6] : [0.3, 0.6], s = k < 17 ? 0.9 : k < 23 ? 0.5 : 0.2;
        X[k * 576 + Math.round(b[0] * 575)] = s; Y[k * 768 + Math.round(b[1] * 767)] = s; }
      return { out: { simcc_x: { data: X, dims: [1, 133, 576] }, simcc_y: { data: Y, dims: [1, 133, 768] } } };
    }
    if (m.t === 'run2' && m.key === 'samE') { if (!TSF.sam) throw new Error('흉내 SAM 꺼짐'); return { out: {} }; }
    if (m.t === 'run2' && m.key === 'samD') {
      if (!TSF.sam) throw new Error('흉내 SAM 꺼짐');
      const th = m.feeds.orig_im_size.data[0], tw = m.feeds.orig_im_size.data[1], pc = m.feeds.point_coords.data, pl = m.feeds.point_labels.data, n = tw * th, M = new Float32Array(4 * n).fill(-1);
      for (let k = 0; k < 4; k++) for (let j = 0; j < pl.length; j++) { if (pl[j] !== 1) continue; const cx = pc[j * 2], cy = pc[j * 2 + 1]; for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= TSF.r * TSF.r) M[k * n + y * tw + x] = 1; }
      for (let j = 0; j < pl.length; j++) { if (pl[j] !== 0) continue; const cx = pc[j * 2], cy = pc[j * 2 + 1]; for (let k = 0; k < 4; k++) for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= (TSF.r / 2) ** 2) M[k * n + y * tw + x] = -1; }
      return { out: { masks: { data: M, dims: [1, 4, th, tw] }, iou_predictions: { data: Float32Array.from([0.9, 0.8, 0.7, 0.6]), dims: [1, 4] } } };
    }
    throw new Error('흉내 못 냄 ' + m.t + ':' + m.key);
  }); })()"""
# 캐릭터 움직이기에 드는 팩을 넣은 척 (크기만 맞는 빈 파일)
PUT = """(async () => { const P = __potato.packs, ids = ['czWasm', 'czM_samE', 'czM_samD', ...P.idsOfPack('bg'), ...P.idsOfPack('erase'), ...P.idsOfPack('rig')];
  for (const f of P.filesOf(ids)) await __potato.store.idb.put('blobs', 'pack:' + f.file, new Blob([new Uint8Array(f.size)])); })()"""
READY = "__potato.ai && __potato.packs && __potato.store && __potato.image && __potato.ts"


def start(pw, files):
    br = pw.chromium.launch(channel='chrome')
    page = br.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(PAGE); page.click('text=만 19세 이상입니다')
    page.wait_for_function(READY)
    page.evaluate(PUT); page.evaluate(FAKE)
    with page.expect_file_chooser() as fc: page.click('.empty-room >> text=그림 열기')
    fc.value.set_files(files); page.wait_for_function("__potato.state.project.canvases.length === %d && __potato.state.bitmaps.size === %d" % (len(files), len(files)))
    return br, page, errs


# 무늬 그림으로 샘플 만들기 (씨앗마다 다른 그림, tweak = 구석에 점 하나만 다른 '거의 같은 그림'). 결과 = 샘플 id
# 정답 고치기 도우미: TSGT(id, f) = 정답을 만든 뒤 f(s, rle)로 고치고 저장, TSOK(id) = 확정
MAKER = r"""(() => {
  window.TSMK = async (seed, o = {}) => {
    const W = o.w || 320, H = o.h || 400, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    let r = seed * 7919 + 13; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    for (let k = 0; k < 16; k++) { g.fillStyle = `hsl(${(rnd() * 360) | 0} 70% ${(25 + rnd() * 30) | 0}%)`; g.fillRect(Math.round(40 + rnd() * (W - 140)), Math.round(40 + rnd() * (H - 140)), Math.round(30 + rnd() * 60), Math.round(30 + rnd() * 60)); }
    if (o.tweak) { g.fillStyle = '#223'; g.fillRect(W - 24, H - 24, 3, 3); }
    const T = __potato.ts, rr = await T.shim.prepareForTrain(c, W, H, null);
    return T.data.create(rr.trace, { name: 'pic-' + seed + (o.tweak ? 'b' : '') + '.png' }, rr.models, T.shim.pipelineInfo());
  };
  window.TSGT = async (id, f) => { const T = __potato.ts.data, s = await T.get(id); for (const p of s.persons) if (!p.removed) T.ensureGt(p, s.image.w, s.image.h); await f(s, __potato.ts.rle); T.touch(s); return T.put(s); };
  window.TSOK = id => __potato.ts.data.setStatus(id, 'confirmed');
})()"""


def rle_decode(r):   # COCO 압축 RLE → 행 우선 0/1 목록 (pycocotools와 따로 짠 것)
    cnts, p, s = [], 0, r['counts']
    while p < len(s):
        x, k, more = 0, 0, True
        while more:
            c = ord(s[p]) - 48; x |= (c & 0x1f) << (5 * k); more = bool(c & 0x20); p += 1; k += 1
            if not more and (c & 0x10): x |= -1 << (5 * k)
        if len(cnts) > 2: x += cnts[-2]
        cnts.append(x)
    h, w = r['size']; m = bytearray(w * h); pos, v = 0, 0
    for c in cnts:
        if v:
            for q in range(pos, pos + c): x, y = divmod(q, h); m[y * w + x] = 1
        pos += c; v ^= 1
    return m
