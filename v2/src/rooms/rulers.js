// 그리기 도우미: 좌우 대칭 그리기(그림판 가운데 세로선을 거울 삼아 맞은편에도 함께 그려요)와 자(가로·세로, 45도씩 곧게).
// (paint.js가 이 파일을 들여서, 여기서는 image.js를 바로 들이지 않아요: 서로 물려서 켜질 때 순서가 꼬이지 않게)
// 붓 속을 고치지 않고 얹어요: 대칭은 붓이 그리는 캔버스 문맥을 감싸서 그릴 때마다 맞은편에도 한 번 더 그리고, 자는 마우스 자리를 곧은 선 위로 옮겨 줘요.
import { emit } from '../core/store.js';
import { settings } from '../core/settings.js';
import { addCmd } from '../core/cmd.js';
import { h } from '../ui/dom.js';

const O = () => ({ sym: false, ruler: '', ...(settings.get('drawAid') || {}) });
export const aidOpt = O, setAid = (k, v) => { settings.set('drawAid', { ...O(), [k]: v }); import('./image.js').then(m => { m.view.optRev++; emit(); m.draw(); }); };
export const RULERS = [['', '끔'], ['hv', '가로·세로'], ['d45', '45도씩']];
const AIDED = t => t === 'brush' || t === 'eraser';

const PATH = new Set(['moveTo', 'lineTo', 'arc', 'arcTo', 'rect', 'roundRect', 'ellipse', 'quadraticCurveTo', 'bezierCurveTo', 'closePath']);
const DRAWS = new Set(['fillRect', 'strokeRect', 'clearRect', 'drawImage', 'fillText', 'strokeText']);
// 좌우 대칭: 붓이 그리는 문맥(lg)을 감싼 것을 돌려줘요. 꺼져 있으면 lg 그대로.
// S = paint.js의 begin()이 준 것(toLayer로 그림판 좌표 → 레이어 그림 좌표), c = 그림판. 레이어를 옮기거나 돌렸어도 그림판 가운데가 거울이에요
export function symWrap(lg, S, c, tool) {
  if (!O().sym || !AIDED(tool) || !lg || !S || !c) return lg;
  const o = S.toLayer({ x: 0, y: 0 }), ex = S.toLayer({ x: 1, y: 0 }), ey = S.toLayer({ x: 0, y: 1 });
  const T = new DOMMatrix([ex.x - o.x, ex.y - o.y, ey.x - o.x, ey.y - o.y, o.x, o.y]), m = T.multiply(new DOMMatrix([-1, 0, 0, 1, c.w, 0])).multiply(T.inverse());   // 레이어 그림 좌표에서의 거울
  const rec = [], flip = t => t.setTransform(m.multiply(t.getTransform())), replay = t => { t.beginPath(); for (const [k, a] of rec) t[k](...a); };
  return new Proxy(lg, {
    get(t, k) {
      const v = t[k]; if (typeof v !== 'function') return v;
      if (k === 'beginPath') return () => { rec.length = 0; t.beginPath(); };
      if (PATH.has(k)) return (...a) => { rec.push([k, a]); return t[k](...a); };
      if (k === 'stroke' || k === 'fill') return (...a) => {
        t[k](...a); t.save(); flip(t);
        if (typeof Path2D !== 'undefined' && a[0] instanceof Path2D) { t[k](...a); t.restore(); return; }
        replay(t); t[k](...a); t.restore(); replay(t);   // 길은 만들 때의 자리로 굳으니, 거울 자리에서 다시 만들어 그리고 원래 길로 돌려놔요
      };
      if (DRAWS.has(k)) return (...a) => { t[k](...a); t.save(); flip(t); t[k](...a); t.restore(); };
      return v.bind(t);
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
// 자: 붓·지우개를 끄는 동안 마우스 자리를 처음 누른 곳(p)을 지나는 곧은 선 위로 옮겨요. 방향은 조금 끌었을 때 가까운 쪽으로 정해요. 꺼져 있으면 api 그대로
export function aidApi(api, p, tool) {
  const kind = O().ruler; if (!kind || !AIDED(tool) || !api || !api.at) return api;
  const at0 = api.at, step = kind === 'hv' ? Math.PI / 2 : Math.PI / 4; let dir = null;
  const at = ev => {
    const q = at0(ev), dx = q.x - p.x, dy = q.y - p.y;
    if (!dir) { if (Math.hypot(dx, dy) * (api.view ? api.view.zoom : 1) < 8) return { x: p.x, y: p.y }; const a = Math.round(Math.atan2(dy, dx) / step) * step; dir = { x: Math.cos(a), y: Math.sin(a) }; }
    const t = dx * dir.x + dy * dir.y; return { x: p.x + t * dir.x, y: p.y + t * dir.y };
  };
  return { ...api, at };
}
// 대칭이 켜져 있으면 거울 선(그림판 가운데 세로선)을 보여 줘요. image.js의 draw에서 (화면 좌표)
export function aidOverlay(g, c, view) {
  if (!O().sym || !AIDED(view.tool) || !c) return;
  const x = Math.round(view.ox + c.w / 2 * view.zoom) + 0.5, y0 = view.oy, y1 = view.oy + c.h * view.zoom;
  g.save(); g.lineWidth = 1; g.setLineDash([6, 4]); g.strokeStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.moveTo(x + 1, y0); g.lineTo(x + 1, y1); g.stroke(); g.strokeStyle = '#7fd4ff'; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke(); g.restore();
}
// 위쪽 줄 (붓·지우개): 좌우 대칭, 자
export function aidBar() {
  // 붓 줄에 칸이 많아서 단추 하나로 모았어요 (누르면 좌우 대칭과 자를 골라요)
  const text = o => (o.sym || o.ruler ? [o.sym ? '대칭' : '', o.ruler ? '자' : ''].filter(Boolean).join('·') + ' 켬 ▾' : '대칭·자 ▾');
  const set = (k, v) => { setAid(k, v); const o = O(); btn.textContent = text(o); btn.classList.toggle('on', !!(o.sym || o.ruler)); };
  const btn = h('button.btn.small.gl-aid' + (O().sym || O().ruler ? '.on' : ''), { 'aria-label': '좌우 대칭과 자', title: '좌우 대칭: 그림판 가운데 세로선을 거울 삼아 맞은편에도 똑같이 그려져요. 자: 끄는 방향에 가까운 쪽으로 선이 곧게 그어져요.', onclick: async e => {
    const r = e.currentTarget.getBoundingClientRect(), o = O(), { showMenu } = await import('../ui/overlay.js');
    showMenu([{ label: '좌우 대칭', checked: !!o.sym, run: () => set('sym', !o.sym) }, '-', { head: '자 (선을 곧게)' }, ...RULERS.map(([v, s]) => ({ label: s, checked: (o.ruler || '') === v, run: () => set('ruler', v) }))], r.left, r.bottom + 2);
  } }, text(O()));
  return [btn];
}
export function aidCmds() {
  const inImage = () => settings.get('room') === 'image', say = async t => (await import('../ui/overlay.js')).toast(t);
  addCmd({ id: 'tool.sym', title: '좌우 대칭 그리기', menu: '도구', group: 'size', room: 'image', keys: 'Shift+M', words: '대칭 거울 미러 symmetry mirror 좌우 붓', enabled: inImage, checked: () => !!O().sym, run: () => { const on = !O().sym; setAid('sym', on); say(on ? '좌우 대칭을 켰어요. 붓과 지우개가 가운데 선 맞은편에도 함께 그려져요.' : '좌우 대칭을 껐어요.'); } });
  addCmd({ id: 'tool.ruler', title: '자 대고 곧게 긋기 (끔 → 가로·세로 → 45도씩)', menu: '도구', group: 'size', room: 'image', words: '자 직선 곧은 선 수평 수직 ruler straight', enabled: inImage, checked: () => !!O().ruler, run: () => { const i = RULERS.findIndex(r => r[0] === O().ruler), n = RULERS[(i + 1) % RULERS.length]; setAid('ruler', n[0]); say(n[0] ? `자: ${n[1]}. 붓과 지우개가 곧게 그어져요.` : '자를 껐어요.'); } });
}
