// '영상에서 따오기' 일꾼: 프레임을 받아 움직임을 재요 (core/mclone.js). 화면이 멈추지 않게 따로 돌아요
import { measure, autoBox } from '../core/mclone.js';
let frames = [], stop = false;
self.onmessage = e => {
  const m = e.data;
  try {
    if (m.t === 'reset') { frames = []; stop = false; return; }
    if (m.t === 'frame') { frames.push(new Uint8Array(m.buf)); return; }
    if (m.t === 'box') { const V = { n: frames.length, W: m.W, H: m.H, F: frames }; const box = autoBox(V, m.k, m.info); frames = []; self.postMessage({ t: 'box', box }); return; }
    if (m.t === 'measure') {
      const V = { n: frames.length, W: m.W, H: m.H, F: frames };
      const r = measure(V, m.ts, m.info, m.box, m.k, { ...m.opt, progress: p => self.postMessage({ t: 'progress', p }), stop: () => stop });
      frames = [];
      const v = r.view; self.postMessage({ t: 'done', r }, [v.B.buffer, v.refA.buffer]);
    }
  } catch (err) { frames = []; self.postMessage({ t: 'error', msg: String((err && err.message) || err) }); }
};
