// 개발용: 영상 클립을 앱의 '영상에서 따오기' 계산(core/mclone.js)으로 재요. 스킬(파이썬)과 견줄 때 써요.
// node tools/mclone-cli.mjs 클립.mp4 --box x,y,w,h [--start s --end s --kind auto]
import { execFileSync } from 'node:child_process';
import { measure } from '../src/core/mclone.js';
const a = process.argv.slice(2), path = a[0], opt = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
const pr = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate', '-of', 'json', path]).toString()).streams[0];
const [fn, fd] = pr.avg_frame_rate.split('/').map(Number), info = { w: pr.width, h: pr.height, fps: fn / fd };
let [x, y, w, h] = (opt('box') || `0,0,${info.w},${info.h}`).split(',').map(Number);
x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y)); w = Math.floor(Math.min(w, info.w - x)); h = Math.floor(Math.min(h, info.h - y)); w -= w % 2; h -= h % 2;
const k = Math.min(1, 640 / Math.max(w, h)), ow = Math.max(2, Math.round(w * k / 2) * 2), oh = Math.max(2, Math.round(h * k / 2) * 2);
const st = opt('start'), en = opt('end'), cmd = ['-v', 'error', ...(st ? ['-ss', st] : []), '-i', path, ...(en ? ['-t', String(en - (st || 0))] : []), '-vf', `crop=${w}:${h}:${x}:${y},scale=${ow}:${oh}:flags=area`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'];
const raw = execFileSync('ffmpeg', cmd, { maxBuffer: 1 << 30 }), sz = ow * oh * 3, n = Math.floor(raw.length / sz), F = [];
for (let i = 0; i < n; i++) F.push(new Uint8Array(raw.buffer, raw.byteOffset + i * sz, sz));
const ts = [...Array(n).keys()].map(i => i / info.fps), t = Date.now();
const r = measure({ n, W: ow, H: oh, F }, ts, info, [x, y, w, h], ow / w, { kind: opt('kind') || 'auto', start: st ? +st : 0 });
delete r.view; delete r.ious;
console.log(JSON.stringify({ ...r, ms: Date.now() - t }));
