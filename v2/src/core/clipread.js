// 내보낼 때 영상 클립을 처음부터 차례로 풀어 써요 (검수 25: 장마다 <video>를 그 시각으로 옮기면(seek) 매번 앞쪽 기준 장면부터 다시 풀어서
// 기준 장면 사이가 긴 영상은 12초에 1분이 넘게 걸렸어요). 영상 파일은 mediabunny로 읽고, 브라우저의 영상 풀기(WebCodecs)로 한 번씩만 풀어요.
// 고르는 장면: 그 시각이나 그 앞에서 시작하는 마지막 장면 (그 시각이 첫 장면보다 앞이면 첫 장면). <video>를 옮겨 찾을 때와 같고,
// 다만 <video>는 시각을 1백만분의 1초 아래로 버려서 장면이 바뀌는 바로 그 시각이면 앞 장면을 보여 줄 때가 있었어요 (같은 빠르기 영상이면 세 장에 한 장꼴로 겹치고 빠졌어요).
// 색: <video>처럼 그려요. 색 정보가 없는 영상은 <video>가 높이 720 미만이면 BT.601, 그 이상이면 BT.709로 보는데, 풀어 낸 장은 늘 BT.709로 봐서 작은 영상만 고쳐 그려요.
// 이 컴퓨터가 못 푸는 형식이면 null을 돌려줘요 (그러면 예전처럼 <video>로 찾아요).
// 풀기가 오류 없이 멈춰 버려도(어떤 컴퓨터의 하드웨어 풀기) 끝없이 기다리지 않아요: 한 장을 정한 시간 안에 못 받으면 오류로 끝내고, 부르는 쪽이 그 클립만 예전처럼 찾아요.
import * as MB from 'mediabunny';

const EPS = 1e-6;   // 시각 비교 여유 (1백만분의 1초)
const JUMP = 2;     // 이만큼(초) 넘게 앞으로 건너뛰면 차례로 풀지 않고 그 자리부터 새로 풀어요
const BT601 = { primaries: 'smpte170m', transfer: 'smpte170m', matrix: 'smpte170m' };
// 기다림 한도 (밀리초): open = 파일 열기, first = 그 자리의 첫 장 (앞 기준 장면부터 풀어야 해서 넉넉히), next = 다음 장. 시험에서 줄여 써요
export const LIMIT = { open: 10000, first: 12000, next: 5000 };

// p를 ms 안에 못 받으면 'stall' 오류로 끝내요. halt()가 참이 되면(멈추기) 바로 'stopped' 오류로 끝내요.
// 늦게 온 것은 late(값)으로 넘겨 닫아요 (풀어 둔 장을 쥐고 있지 않게)
export function within(p, ms, late, halt) {
  let timer = 0, poll = 0, gone = false;
  const cut = new Promise((_, no) => {
    timer = setTimeout(() => { gone = true; no(new Error('stall')); }, ms);
    if (halt) poll = setInterval(() => { if (halt()) { gone = true; no(new Error('stopped')); } }, 200);
  });
  p.then(v => { if (gone && late) late(v); }, () => {});
  return Promise.race([p, cut]).finally(() => { clearTimeout(timer); clearInterval(poll); });
}

// 색 정보가 없는 작은 영상의 장을 BT.601로 다시 만들어요 (화소는 그대로)
async function as601(f) {
  const buf = new Uint8Array(f.allocationSize()), layout = await within(f.copyTo(buf), LIMIT.next);
  return new VideoFrame(buf, { format: f.format, codedWidth: f.codedWidth, codedHeight: f.codedHeight, timestamp: f.timestamp, layout, visibleRect: f.visibleRect, displayWidth: f.displayWidth, displayHeight: f.displayHeight, colorSpace: { ...BT601, fullRange: !!f.colorSpace.fullRange } });
}

export async function openClipReader(blob) {
  let input = null;
  try {
    input = new MB.Input({ source: new MB.BlobSource(blob), formats: MB.ALL_FORMATS });
    const tr = await input.getPrimaryVideoTrack();
    if (!tr || !(await tr.canDecode())) { input.dispose(); return null; }
    const tcs = await tr.getColorSpace().catch(() => ({})), bare = !tcs.matrix && !tcs.primaries;   // 파일에 색 정보가 없어요
    // 색 정보가 없는 작은 영상은 풀기 설정에 BT.601을 적어 둬요 (풀어 낸 장이 <video>와 같은 색으로 나와요)
    const small = bare && ((await tr.getRotation()) % 180 ? tr.displayWidth : tr.displayHeight) < 720;   // 돌리기 전 높이로 재요
    const src = small ? Object.create(tr, { getDecoderConfig: { value: async () => ({ ...(await tr.getDecoderConfig()), colorSpace: { ...BT601, fullRange: !!tcs.fullRange } }) } }) : tr;
    const sink = new MB.VideoSampleSink(src), W = tr.displayWidth, H = tr.displayHeight;
    if (!(W > 0 && H > 0)) { input.dispose(); return null; }
    let it = null, cur = null, nxt = null, end = false, last = -Infinity, busy = Promise.resolve(), shown = null, cv = null;
    const free = () => { if (shown) shown.close(); shown = null; };
    const drop = () => { if (cur) cur.close(); if (nxt) nxt.close(); cur = nxt = null; end = false; if (it) it.return().catch(() => {}); it = null; };
    // 한 장 받기 (한도 안에: 늦게 온 장은 닫아요)
    const pull = async (ms, halt) => { const r = await within(it.next(), ms, r => { if (r && !r.done && r.value) r.value.close(); }, halt); if (r.done) { end = true; return null; } return r.value; };
    // t초에 보이는 장면: { videoWidth, videoHeight, pic(VideoFrame, 돌려 찍은 영상은 캔버스) } (다음 부를 때까지 그대로 써요)
    const at = async (t, halt) => {
      free();   // 앞 장은 이미 그렸어요 (풀어 둔 장을 오래 쥐고 있지 않게)
      if (!it || t < last - EPS || (nxt && t > nxt.timestamp + JUMP)) { drop(); it = sink.samples(Math.max(0, t))[Symbol.asyncIterator](); nxt = await pull(LIMIT.first, halt); }
      last = t;
      while (nxt && nxt.timestamp <= t + EPS) { if (cur) cur.close(); cur = nxt; nxt = end ? null : await pull(LIMIT.next, halt); }
      const s = cur || nxt; if (!s) return null;
      let f = s.toVideoFrame();
      if (small && f.colorSpace.matrix !== 'smpte170m') {   // 설정이 먹지 않으면 장마다 고쳐요 (조금 느려요)
        if (!f.format) { f.close(); throw new Error('nocopy'); } const g = await as601(f).finally(() => f.close()); f = g; }
      if (!s.rotation && !s.flip) { shown = f; return { videoWidth: W, videoHeight: H, pic: f }; }
      // 돌려 찍은 영상: 돌린 모습을 캔버스에 (<video>처럼)
      if (!cv) { cv = document.createElement('canvas'); cv.width = W; cv.height = H; }
      const g = cv.getContext('2d'), r = new MB.VideoSample(f, { rotation: s.rotation, flip: s.flip, timestamp: s.timestamp });
      g.clearRect(0, 0, W, H); r.draw(g, 0, 0, W, H); r.close(); f.close();
      return { videoWidth: W, videoHeight: H, pic: cv };
    };
    return {
      W, H,
      at: (t, halt) => (busy = busy.catch(() => {}).then(() => at(t, halt))),   // 하나씩 차례로. halt = 멈추기를 눌렀는지 (그러면 기다리지 않고 'stopped' 오류)
      close: () => { free(); drop(); try { input.dispose(); } catch (_) { /* 이미 닫았어요 */ } },
    };
  } catch (_) { try { if (input) input.dispose(); } catch (__) { /* 이미 닫았어요 */ } return null; }
}
