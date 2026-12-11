// 개발용: 스킬(파이썬) 결과와 앱 계산(core/mclone.js) 결과 견주기.  node tools/mclone-compare.mjs <왕복 시험 폴더>
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { prepData, atPrepped } from '../src/core/motioncalc.js';
const dir = process.argv[2], only = process.argv.slice(3); let bad = 0;
for (const f of readdirSync(dir).filter(f => f.endsWith('.mp4'))) {
  const name = f.slice(0, -4); if (only.length && !only.includes(name)) continue;
  const J = JSON.parse(readFileSync(`${dir}/${name}/${name}.potelook.json`, 'utf8')), M = Object.values(J.motions)[0], box = J.source.box.join(',');
  const R = JSON.parse(execFileSync(process.execPath, ['tools/mclone-cli.mjs', `${dir}/${f}`, '--box', box], { maxBuffer: 1 << 28 }).toString());
  const fps = J.source.fps, fr = 1 / fps, slot = Object.keys(J.look).find(k => ['ain', 'aloop', 'aout'].includes(k) && J.look[k]);
  const a = prepData(M), b = prepData(R.motion); let dp = 0, ds = 0, dop = 0;
  for (let i = 0; i <= 40; i++) {
    const p = i / 40, x = atPrepped(a, p, 100, 100, 1), y = atPrepped(b, p, 100, 100, 1); if (Math.max(x.op, y.op) < 0.1) continue;   // 안 보이는 때의 자리는 견주지 않아요
   
    dp = Math.max(dp, Math.abs(x.tx - y.tx), Math.abs(x.ty - y.ty)); ds = Math.max(ds, Math.abs(x.sx - y.sx), Math.abs(x.sy - y.sy)); dop = Math.max(dop, Math.abs(x.op - y.op));
  }
  const dt0 = Math.abs(J.source.place.t0 - R.place.t0) / fr, dd = Math.abs(J.look[slot].d - R.look[R.slot].d) / fr, dg = Math.abs((J.look.gap || 0) - (R.look.gap || 0)) / fr;
  const dxy = Math.max(Math.abs(J.source.place.x - R.place.x), Math.abs(J.source.place.y - R.place.y));
  const same = R.kind === M.kind && (J.look.per || null) === (R.look.per || null) && (J.look.order || null) === (R.look.order || null);
  const ok = same && dp <= 2 && ds <= 0.03 && dt0 <= 1 && dd <= 1 && dg <= 1 && dxy <= 2;
  if (!ok) bad++;
  console.log(`${name.padEnd(12)} ${ok ? 'ok  ' : 'FAIL'} 움직임 자리 ${dp.toFixed(2)}% 크기 ${ds.toFixed(3)} 진하기 ${dop.toFixed(2)} 시작 ${dt0.toFixed(2)}f 길이 ${dd.toFixed(2)}f 간격 ${dg.toFixed(2)}f 화면 자리 ${dxy.toFixed(2)}%  ${same ? '' : `종류 ${M.kind}/${R.kind} ${J.look.per}/${R.look.per} ${J.look.order}/${R.look.order}`}  칸 ${R.act.join(',')}  ${R.ms}ms`);
}
process.exit(bad ? 1 : 0);
