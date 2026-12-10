// 색 고르기 창: 색 띠(무지개)와 밝기·선명함 네모로 색을 고르고, 지금 색·바탕색을 바꾸고, 최근에 쓴 색과 색 견본을 꺼내요.
// 그림판 옆에 띄워 두고 그리면서 쓸 수 있어요 (다른 곳을 눌러도 닫히지 않아요). 고른 색은 붓·도형·채우기·그라디언트 시작 색(paint.color)이 돼요
import { settings } from '../core/settings.js';
import { addCmd, run, keysOf } from '../core/cmd.js';
import { emit } from '../core/store.js';
import { h, icon, clamp, drag, fmtKeys } from './dom.js';

const PO = () => settings.get('paint') || {}, setP = (k, v) => settings.set('paint', { ...PO(), [k]: v });
const HEX = /^#[0-9a-f]{6}$/i, fg = () => (HEX.test(PO().color) ? PO().color.toLowerCase() : '#111111'), bg = () => (HEX.test(PO().bg) ? PO().bg.toLowerCase() : '#ffffff');
export const hexOf = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
export const rgbOf = c => { const v = parseInt(String(c).slice(1), 16) || 0; return [v >> 16 & 255, v >> 8 & 255, v & 255]; };
export function hsvOf(c) { const [r, g, b] = rgbOf(c).map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let hh = 0; if (d) hh = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [hh * 60, mx ? d / mx : 0, mx]; }
export function hsvHex(hh, s, v) { const f = n => { const k = (n + hh / 60) % 6; return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255; }; return hexOf(f(5), f(3), f(1)); }
// 적은 글자를 색으로: 'f00', '#ff0000', 'FF0000' 모두 돼요. 색이 아니면 null
export const readHex = t => { let s = String(t || '').trim().replace(/^#/, ''); if (/^[0-9a-f]{3}$/i.test(s)) s = s.replace(/./g, ch => ch + ch); return /^[0-9a-f]{6}$/i.test(s) ? '#' + s.toLowerCase() : null; };

// 최근에 쓴 색: 색이 바뀐 뒤 잠깐 그대로면(끌어서 고르는 중간 색은 빼고) 맨 앞에 넣어요. 어디서 바꿨든(색 칸·스포이트·이 창) 같아요
const RECENT = 12; let noteT = 0, lastFg = fg();
export const recent = () => (settings.get('recentColors') || []).filter(c => HEX.test(c)).slice(0, RECENT);
export function noteColor(c) { c = String(c || '').toLowerCase(); if (!HEX.test(c)) return; const r = recent(); if (r[0] === c) return; settings.set('recentColors', [c, ...r.filter(x => x !== c)].slice(0, RECENT)); }
settings.on(k => { if (k !== 'paint') return; const c = fg(); if (c === lastFg) return; lastFg = c; clearTimeout(noteT); noteT = setTimeout(() => noteColor(c), 600); });

let re = emit;   // 색이 바뀐 뒤 위쪽 줄의 색 칸도 새 색을 보이게 (image.js가 알려 준 것)
const changed = () => { try { re(); } catch (_) { emit(); } };
export function setColor(c, which = 'color') { if (!HEX.test(c)) return; setP(which, c.toLowerCase()); changed(); }
export function swapColors() { const a = fg(), b = bg(); settings.set('paint', { ...PO(), color: b, bg: a }); changed(); }

let pop = null;
export const colorPanelOpen = () => !!pop;
export function closeColorPanel() { if (!pop) return; pop.off(); pop.el.remove(); pop = null; }
export function openColorPanel(anchor) {
  if (pop) { closeColorPanel(); return null; }
  const W = 208, H = 140, sv = h('canvas.cpx-sv', { width: W, height: H, tabindex: 0, role: 'slider', 'aria-label': '밝기와 선명함' }), hue = h('canvas.cpx-hue', { width: W, height: 14, tabindex: 0, role: 'slider', 'aria-label': '색 띠' });
  const dot = h('span.cpx-dot'), bar = h('span.cpx-bar'), hex = h('input.text.cpx-hex', { type: 'text', 'aria-label': '색 번호', maxlength: 7, spellcheck: 'false' });
  const cf = h('button.cpx-fg', { title: '지금 색 (그리는 색)', 'aria-label': '지금 색' }), cb = h('button.cpx-bg', { title: '바탕색 (바꿔 쓸 두 번째 색)', 'aria-label': '바탕색' });
  const rec = h('div.cpx-chips'), sws = h('div.cpx-chips');
  let which = 'color', [hh, ss, vv] = hsvOf(fg()), shown = '';
  const cur = () => (which === 'color' ? fg() : bg());
  const paintSv = () => { const g = sv.getContext('2d'); g.fillStyle = hsvHex(hh, 1, 1); g.fillRect(0, 0, W, H); let gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, W, H); };
  const chips = (box, list, empty) => box.replaceChildren(...(list.length ? list.map(c => h('button.cpx-chip', { title: c, 'aria-label': '색 ' + c, style: 'background:' + c, onclick: () => { noteColor(c); setColor(c, which); } })) : [h('span.cpx-none', null, empty)]));
  // 화면을 지금 값에 맞춰요. 밖에서 색이 바뀌었으면(스포이트·색 칸) 그 색으로 따라가요. 회색·검정에서는 고르던 색 띠 자리를 그대로 둬요
  const sync = () => {
    const c = cur(); if (c !== shown) { if (hsvHex(hh, ss, vv) !== c) { const [a, b, d] = hsvOf(c); if (b > 0 && d > 0) hh = a; ss = d > 0 ? b : ss; vv = d; } shown = c; paintSv(); }
    dot.style.left = ss * 100 + '%'; dot.style.top = (1 - vv) * 100 + '%'; dot.style.background = c; bar.style.left = hh / 360 * 100 + '%';
    if (document.activeElement !== hex) hex.value = c;
    cf.style.background = fg(); cb.style.background = bg(); cf.classList.toggle('on', which === 'color'); cb.classList.toggle('on', which === 'bg');
    chips(rec, recent(), '색을 고르면 여기에 모여요.'); chips(sws, (settings.get('swatches') || []).filter(c => HEX.test(c)).slice(0, 24), '담아 둔 견본이 없어요.');
  };
  const put = (live = false) => { const c = hsvHex(hh, ss, vv); shown = c; setP(which, c); paintSv(); sync(); if (!live) changed(); };
  const svAt = ev => { const r = sv.getBoundingClientRect(); ss = clamp((ev.clientX - r.left) / r.width, 0, 1); vv = 1 - clamp((ev.clientY - r.top) / r.height, 0, 1); put(true); };
  const hueAt = ev => { const r = hue.getBoundingClientRect(); hh = clamp((ev.clientX - r.left) / r.width, 0, 1) * 359.999; put(true); };
  sv.addEventListener('pointerdown', e => { e.preventDefault(); sv.focus(); svAt(e); drag(e, svAt, () => put()); });
  hue.addEventListener('pointerdown', e => { e.preventDefault(); hue.focus(); hueAt(e); drag(e, hueAt, () => put()); });
  // 화살표 키로도 조금씩 (마우스 없이도 고를 수 있게)
  sv.addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); ss = clamp(ss + d[0] * 0.02, 0, 1); vv = clamp(vv + d[1] * 0.02, 0, 1); put(); });
  hue.addEventListener('keydown', e => { const d = { ArrowLeft: -3, ArrowRight: 3 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); hh = clamp(hh + d, 0, 359.999); put(); });
  { const g = hue.getContext('2d'), gr = g.createLinearGradient(0, 0, W, 0); for (let i = 0; i <= 6; i++) gr.addColorStop(i / 6, hsvHex(i * 60 % 360, 1, 1)); g.fillStyle = gr; g.fillRect(0, 0, W, 14); }
  const useHex = () => { const c = readHex(hex.value); if (!c) { hex.value = cur(); return; } noteColor(c); hex.value = c; setColor(c, which); };
  hex.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); useHex(); hex.blur(); } e.stopPropagation(); });
  hex.addEventListener('change', useHex);
  cf.addEventListener('click', () => { which = 'color'; shown = ''; sync(); }); cb.addEventListener('click', () => { which = 'bg'; shown = ''; sync(); });
  const head = h('div.cpx-head', null, h('span', null, '색'), h('span.grow'), h('button.icon-btn.small', { title: '닫기', 'aria-label': '색 고르기 창 닫기', onclick: closeColorPanel }, icon('close', 14)));
  const el = h('div.cpx', { role: 'dialog', 'aria-label': '색 고르기' }, head,
    h('div.cpx-svbox', null, sv, dot), h('div.cpx-huebox', null, hue, bar),
    h('div.cpx-row', null, h('span.cpx-two', null, cb, cf), h('button.btn.small', { title: `지금 색과 바탕색을 서로 바꿔요 (${fmtKeys(keysOf('tool.swapColors'))})`, 'aria-label': '지금 색과 바탕색 바꾸기', onclick: swapColors }, '⇄'), hex,
      h('button.btn.small', { title: '그림에서 색을 뽑아요', onclick: () => run('tool.eyedrop') }, '스포이트')),
    h('div.cpx-sub', null, '최근에 쓴 색'), rec,
    h('div.cpx-sub', null, '색 견본', h('span.grow'), h('button.cpx-link', { onclick: () => run('tool.swatches') }, '고치기…')), sws);
  el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeColorPanel(); } });
  document.body.append(el);
  // 자리: 누른 단추 바로 아래 (화면 밖으로 나가지 않게). 머리 줄을 끌어 옮겨요
  const place = (x, y) => { el.style.left = clamp(x, 4, innerWidth - el.offsetWidth - 4) + 'px'; el.style.top = clamp(y, 4, innerHeight - el.offsetHeight - 4) + 'px'; };
  const saved = settings.get('colorPanelAt'), r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
  if (r && r.width) place(r.left, r.bottom + 6); else if (saved) place(saved.x, saved.y); else place(64, 96);
  head.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; const b = el.getBoundingClientRect(), dx = e.clientX - b.left, dy = e.clientY - b.top; drag(e, ev => place(ev.clientX - dx, ev.clientY - dy), () => { const q = el.getBoundingClientRect(); settings.set('colorPanelAt', { x: Math.round(q.left), y: Math.round(q.top) }); }); });
  pop = { el, off: settings.on(k => { if (k === 'room') closeColorPanel(); else if (k === 'paint' || k === 'recentColors' || k === 'swatches') sync(); }) };   // 다른 작업실로 가면 닫아요
  sync(); return el;
}
// 위쪽 줄의 '색 고르기' 단추 (image.js). re = 색이 바뀐 뒤 위쪽 줄을 다시 그리게 하는 일
export function colorBtn(onChange) {
  if (onChange) re = onChange;
  return h('button.btn.small.cpx-open', { 'aria-label': '색 고르기 창', title: `색 띠와 네모로 색을 고르고, 최근에 쓴 색과 견본을 꺼내요 (${fmtKeys(keysOf('tool.colors'))})`, onclick: e => openColorPanel(e.currentTarget) }, h('span.cpx-mini', { style: `background:${fg()}` }), '색…');
}

const inImage = () => settings.get('room') === 'image';
addCmd({ id: 'tool.colors', title: '색 고르기 창 열기·닫기', menu: '도구', group: 'color', keys: 'Shift+P', words: '색상환 컬러 피커 color picker 팔레트 최근 색 hsv 색상 채도 명도', checked: colorPanelOpen, enabled: inImage, run: () => openColorPanel(document.querySelector('.cpx-open')) });
addCmd({ id: 'tool.swapColors', title: '지금 색과 바탕색 바꾸기', menu: '도구', group: 'color', keys: 'Shift+X', words: '전경색 배경색 바꾸기 swap 교체 두 색', enabled: inImage, run: swapColors });
