// 패널 자리 (포테 스튜디오): 화면 방식은 '작업실 나누기' 하나예요. 자리는 정해져 있고 끌어서 옮기지 않아요.
//   왼쪽 236px: 보관함 (컷 작업실은 효과음 탭도)
//   오른쪽 300px: 탭(속성·보정·AI·기록 …) + 이미지 작업실은 아래에 레이어가 늘 보여요
// 왼쪽·오른쪽은 접고 펼 수 있고(작업실마다 기억), 경계를 끌어 넓이를 바꿔요.
import { h, clamp, drag } from './dom.js';
import { settings } from '../core/settings.js';
import { PANELS } from './panels.js';
import { showMenu } from './overlay.js';

const ZONES = ['left', 'right'];
// 작업실마다 자리: tabs = 탭으로 바꿔 보는 패널, pin = 탭 아래 늘 보이는 패널
const BASE = {
  image: { left: ['media', 'sfx'], right: ['props', 'adjust', 'ai', 'history'], pin: 'layers' },
  cut: { left: ['media', 'sfx'], right: ['cutProps', 'ai', 'history', 'dub'], pin: 'cutEls' },
  video: { left: ['media'], right: ['vidProps', 'ai', 'history', 'dub'] },
  character: { left: ['media'], right: ['history', 'jobs'] },
  batch: { left: ['media'], right: ['history', 'jobs'] },
};
const SIZE = { left: 236, right: 300 };
const MIN = { left: 180, right: 260 }, MAX = { left: 460, right: 520 };

const room = () => settings.get('room');
const base = () => BASE[room()] || BASE.batch;
// 패널이 지금 쓸 수 있는지 (실험실 기능의 패널은 켜야 보여요)
const usable = id => PANELS[id] && (!PANELS[id].shown || PANELS[id].shown());
const tabsOf = () => base().right.filter(usable);
const pinOf = () => (base().pin && usable(base().pin) ? base().pin : null);

// 작업실마다 기억하는 것: 고른 탭, 넓이, 접힘
function state0() {
  const all = settings.get('dock') || {}, S = all[room()] || {};
  return { left: { active: S.left && S.left.active, size: (S.left && S.left.size) || SIZE.left, fold: !!(S.left && S.left.fold) }, right: { active: S.right && S.right.active, size: (S.right && S.right.size) || SIZE.right, fold: !!(S.right && S.right.fold) }, unfold: S.unfold || null };
}
function save(S) { settings.set('dock', { ...(settings.get('dock') || {}), [room()]: S }); }
const tabsIn = z => (z === 'left' ? base().left.filter(usable) : tabsOf());
const activeIn = (S, z) => { const t = tabsIn(z); return t.includes(S[z].active) ? S[z].active : t[0] || null; };

export function layout() { return state0(); }
export function resetLayout() { const all = { ...(settings.get('dock') || {}) }; delete all[room()]; settings.set('dock', all); }
export const folded = z => state0()[z] && state0()[z].fold;
export const hasPanel = id => { const S = state0(); if (id === pinOf()) return !S.right.fold; return ZONES.some(z => !S[z].fold && activeIn(S, z) === id); };
export function foldZone(z, on = !folded(z), active) {
  const S = state0(); if (!S[z]) return; S[z].fold = !!on; if (active && tabsIn(z).includes(active)) S[z].active = active;
  save(S);
}
// 그림만 크게: 양쪽을 접어요. 다시 누르면 접기 전 모양으로
export const focusOn = () => !!state0().unfold;
export function toggleFocus() {
  const S = state0();
  if (S.unfold) { ZONES.forEach(z => { S[z].fold = !!S.unfold[z]; }); S.unfold = null; }
  else { S.unfold = { left: S.left.fold, right: S.right.fold }; ZONES.forEach(z => { S[z].fold = true; }); }
  save(S);
}
// 패널 보이기: 그 패널이 있는 자리를 펼치고 탭을 그것으로
export function togglePanel(id) {
  const S = state0(), z = ZONES.find(x => tabsIn(x).includes(id)) || (id === pinOf() ? 'right' : null); if (!z) return;
  if (!S[z].fold && activeIn(S, z) === id && id !== pinOf()) S[z].fold = true; else { S[z].fold = false; if (id !== pinOf()) S[z].active = id; }
  save(S);
}
export function showPanel(id) { const S = state0(); if (id === 'jobs' && !ZONES.some(x => tabsIn(x).includes('jobs'))) id = 'ai';   // AI 작업 목록은 AI 칸 안에 있어요
  const z = ZONES.find(x => tabsIn(x).includes(id)); if (!z) return; S[z].fold = false; S[z].active = id; save(S); }

const bodies = {};
// 자리마다 바로 전에 보이던 것: 탭 밑줄 자리와 고른 패널. 다시 그릴 때 바뀐 자리만 움직이게 해요 (한쪽 탭을 바꿨는데 반대쪽까지 새로 나타나듯 깜빡이지 않게)
const seen = { left: {}, right: {} };
const NAME = { left: '왼쪽', right: '오른쪽' };

export function renderDock(work, center) {
  const S = state0();
  const zone = z => {
    const tabs = tabsIn(z), act = activeIn(S, z), pin = z === 'right' ? pinOf() : null;
    if (!tabs.length && !pin) { bodies[z] = null; bodies[z + 'Pin'] = null; return h('section.zone.' + z + '.empty', { 'data-zone': z }); }
    // 접은 자리: 가장자리에 탭 이름만 얇게 남아요. 누르면 그 패널로 펼쳐져요
    if (S[z].fold) { bodies[z] = null; bodies[z + 'Pin'] = null; return h('section.zone.' + z + '.folded', { 'data-zone': z, 'aria-label': NAME[z] + ' 패널 (접힘)' }, [...tabs, ...(pin ? [pin] : [])].map(id => h('button.fold-tab', { title: `${PANELS[id].title} 펼치기`, onclick: () => foldZone(z, false, id) }, PANELS[id].title))); }
    const el = h('section.zone.' + z, { 'data-zone': z, 'aria-label': NAME[z] + ' 패널' });
    el.style.setProperty('--size', S[z].size + 'px');
    const bar = h('div.zone-tabs', { role: 'tablist' });
    const line = h('span.tab-line', { 'aria-hidden': 'true' });
    tabs.forEach(id => bar.append(h('button.zone-tab' + (id === act ? '.on' : ''), { oncontextmenu: e => { e.preventDefault(); showMenu([{ label: `'${PANELS[id].title}' 탭 보기`, run: () => showPanel(id) }, { label: (NAME[z] || '') + ' 자리 접기', run: () => foldZone(z, true) }, '-', { label: '패널 모두 숨기기 (그림만 크게)', run: () => toggleFocus() }], e.clientX, e.clientY); },
      role: 'tab', 'aria-selected': String(id === act), 'data-panel': id,
      onclick: () => { const N = state0(); if (activeIn(N, z) === id) return; N[z].active = id; save(N); },   // 누를 때의 값을 새로 읽어요 (이 자리는 다른 쪽이 바뀌어도 다시 만들지 않으니까요)
    }, PANELS[id].title)));
    bar.append(line, h('button.icon-btn.zone-fold', { title: `${NAME[z]} 패널 접기`, 'aria-label': `${NAME[z]} 패널 접기`, onclick: () => foldZone(z, true) }, z === 'left' ? '‹' : '›'));
    const key = room() + ':' + act, isNew = seen[z].key !== key; seen[z].key = key;
    const body = h('div.zone-body' + (isNew ? '.fresh' : ''), { role: 'tabpanel' });
    bodies[z] = act ? { el: body, id: act, fresh: isNew } : null;
    if (seen[z].w) { line.style.transition = 'none'; line.style.opacity = '1'; line.style.width = seen[z].w + 'px'; line.style.transform = `translateX(${seen[z].x}px)`; } else line.style.transition = 'none';   // 밑줄은 전에 있던 자리에서 시작해요 (처음이면 움직임 없이 제자리에)
    el.append(bar, body);
    if (pin) {
      const pb = h('div.zone-body.pin-body');
      bodies[z + 'Pin'] = { el: pb, id: pin };
      el.append(h('div.pin-head', null, h('span.grow', null, PANELS[pin].title), ...(PANELS[pin].actions ? PANELS[pin].actions() : [])), pb);
    } else bodies[z + 'Pin'] = null;
    requestAnimationFrame(() => { const first = !seen[z].w; if (!first) { void line.offsetWidth; line.style.transition = ''; } placeLine(bar, z); if (first) requestAnimationFrame(() => { line.style.transition = ''; }); });
    return el;
  };
  const split = z => h('div.split.v' + (!S[z].fold && (tabsIn(z).length || (z === 'right' && pinOf())) ? '' : '.empty'), {
    role: 'separator', 'aria-orientation': 'vertical', title: '끌어서 넓이 바꾸기, 두 번 누르면 이 자리 접기',
    ondblclick: () => foldZone(z, true),
    onpointerdown: e => {
      const N = state0(), s0 = N[z].size, el = work.querySelector('.zone.' + z);
      drag(e, ev => {
        const d = z === 'left' ? ev.clientX - e.clientX : e.clientX - ev.clientX;
        N[z].size = clamp(s0 + d, MIN[z], MAX[z]); el.style.setProperty('--size', N[z].size + 'px'); dispatchEvent(new Event('resize'));
      }, () => { if (N[z].size !== s0) save(N); });
    },
  });
  // 바뀐 자리만 바꿔 끼워요: 가운데(그림판)와 안 바뀐 쪽은 그대로 둬서, 한쪽 탭을 바꿔도 다른 곳의 움직임이 처음부터 다시 돌지 않아요
  const sigOf = z => JSON.stringify([room(), tabsIn(z), activeIn(S, z), z === 'right' ? pinOf() : null, S[z].fold, S[z].size, z === 'right' && pinOf() && PANELS[pinOf()].actions ? 1 : 0]);
  const mid = work.dockMid && work.dockMid.parentNode === work && work.dockMid.firstChild === center ? work.dockMid : null;
  if (!mid) {
    work.dockMid = h('div.mid', null, center); work.dockSig = { left: sigOf('left'), right: sigOf('right') };
    work.replaceChildren(zone('left'), split('left'), work.dockMid, split('right'), zone('right'));
  } else for (const z of ZONES) {
    const sg = sigOf(z); if (work.dockSig[z] === sg) continue; work.dockSig[z] = sg;
    const oz = work.querySelector(':scope > .zone.' + z), os = z === 'left' ? oz.nextElementSibling : oz.previousElementSibling;
    oz.replaceWith(zone(z)); os.replaceWith(split(z));
  }
  document.body.toggleAttribute('data-focus', !!S.unfold);
  updatePanels(true);
}
// 탭 밑줄: 고른 탭 아래로 미끄러져요 (transform만 움직여요)
function placeLine(bar, z) {
  const on = bar.querySelector('.zone-tab.on'), line = bar.querySelector('.tab-line'); if (!line) return;
  if (!on) { line.style.opacity = '0'; return; }
  line.style.opacity = '1'; line.style.width = on.offsetWidth + 'px'; line.style.transform = `translateX(${on.offsetLeft}px)`;
  if (z && on.offsetWidth) { seen[z].w = on.offsetWidth; seen[z].x = on.offsetLeft; }
}

let rendering = false;
export const isRendering = () => rendering;   // 다시 그리는 동안 생기는 초점 변화는 무시해요
export function updatePanels(force) {
  rendering = true; try { updatePanels0(force); } finally { rendering = false; }
}
function updatePanels0(force) {
  for (const z of ['left', 'right', 'rightPin']) {
    const b = bodies[z]; if (!b || !b.id || !b.el.isConnected) continue;
    // 글자를 적고 있는 중에는 다시 그리지 않아요 (적던 칸이 사라지지 않게)
    const a = document.activeElement;
    if (!force && a && b.el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) continue;
    // 다시 그리면 누르고 있던 단추가 사라져요. 같은 것을 찾아 다시 붙잡아서 Delete·Enter가 엉뚱한 데로 가지 않게 해요
    const keep = a && b.el.contains(a) && a.dataset && a.dataset.id ? a.dataset.id : null;
    // 패널이 key()를 주면 그 값이 그대로일 때 다시 그리지 않아요 (보관함에 그림이 수백 장이어도 레이어 끌기 같은 다른 일이 느려지지 않게)
    const k = PANELS[b.id].key ? b.id + '|' + PANELS[b.id].key() : null;
    if (!force && k && b.el.panelKey === k) continue;
    if (!force && k && PANELS[b.id].patch && PANELS[b.id].patch(b.el)) { b.el.panelKey = k; continue; }   // 작은 변화는 패널이 제자리에서 고쳐요
    const top = b.el.scrollTop; b.el.replaceChildren(); b.el.className = 'zone-body' + (z === 'rightPin' ? ' pin-body' : '') + (b.fresh ? ' fresh' : ''); PANELS[b.id].render(b.el); b.el.scrollTop = top;
    b.el.panelKey = k;
    if (keep) { const again = [...b.el.querySelectorAll('[data-id]')].find(x => x.dataset.id === keep); if (again) again.focus({ preventScroll: true }); }
  }
}
