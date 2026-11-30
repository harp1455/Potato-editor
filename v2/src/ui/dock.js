// 패널 배치: 왼쪽·오른쪽·아래 세 자리에 패널을 탭으로 붙여요. 탭을 끌어 다른 자리로 옮기고, 경계를 끌어 넓이를 바꿔요.
// '작업실 나누기'는 작업실마다 배치를 따로 기억하고, '한 화면에 모두'는 배치 하나만 써요. 둘 다 이 파일 하나로 돌아가요.
// 자리는 통째로 접을 수 있어요(탭은 그대로, 가장자리에 얇은 줄만 남아요). 그림을 넓게 볼 때 패널을 하나씩 끄지 않아도 돼요
import { h, clamp, drag } from './dom.js';
import { settings } from '../core/settings.js';
import { PANELS } from './panels.js';

const ZONES = ['left', 'right', 'bottom'];
const BASE = {
  image: { left: ['media'], right: ['layers', 'props', 'nai', 'dub', 'history'], bottom: [] },
  cut: { left: ['media', 'sfx'], right: ['history', 'jobs', 'dub'], bottom: [] },
  video: { left: ['media'], right: ['history', 'jobs', 'dub'], bottom: [] },
  other: { left: ['media'], right: ['history', 'jobs'], bottom: [] },
  single: { left: ['media', 'history'], right: ['layers', 'props', 'nai', 'dub', 'jobs'], bottom: [] },
};
const SIZE = { left: 232, right: 272, bottom: 180 };
const LATE = { dub: ['room:video', 'room:cut'] };   // 패널 → 나중에 기본 배치에 들어간 작업실

const keyOf = () => settings.get('layoutMode') === 'single' ? 'single' : 'room:' + settings.get('room');
function fresh() {
  const b = settings.get('layoutMode') === 'single' ? BASE.single : (BASE[settings.get('room')] || BASE.other);
  const L = { known: Object.keys(PANELS), late: Object.keys(LATE) }; ZONES.forEach(z => { L[z] = { tabs: [...b[z]], active: b[z][0] || null, size: SIZE[z] }; });   // 새 배치는 이미 다 들어 있어요 (빼면 다시 넣지 않게)
  return L;
}
export function layout() {
  const all = settings.get('layouts'), L = all[keyOf()];
  if (L && ZONES.every(z => L[z] && Array.isArray(L[z].tabs))) {
    ZONES.forEach(z => { L[z].tabs = L[z].tabs.filter(id => PANELS[id]); });
    // 새 버전에서 생긴 패널은 제자리에 한 번 넣어 줘요 (그 뒤로 사용자가 빼면 다시 넣지 않아요)
    const F = fresh(), known = L.known || ['media', 'layers', 'props', 'history', 'jobs'];
    ZONES.forEach(z => F[z].tabs.forEach(id => { if (!known.includes(id) && !ZONES.some(y => L[y].tabs.includes(id))) L[z].tabs.push(id); }));
    // 원래 있던 패널이 나중에 이 작업실 기본 배치에 들어간 것도 예전 배치에 한 번만 넣어 줘요 (더빙 탭이 영상·컷 작업실에 들어갔어요). 그 뒤로 빼면 다시 넣지 않아요
    const late = L.late || (L.late = []);
    for (const [id, keys] of Object.entries(LATE)) if (keys.includes(keyOf()) && !late.includes(id)) { late.push(id); const z = ZONES.find(y => F[y].tabs.includes(id)); if (z && !ZONES.some(y => L[y].tabs.includes(id))) L[z].tabs.push(id); }
    L.known = Object.keys(PANELS);
    return L;
  }
  return fresh();
}
function save(L) { settings.set('layouts', { ...settings.get('layouts'), [keyOf()]: L }); }
export function resetLayout() { const all = { ...settings.get('layouts') }; delete all[keyOf()]; settings.set('layouts', all); }
// 접은 자리 { left, right, bottom }: 작업실마다 따로 기억해요
const foldOf = L => L.fold || (L.fold = {}), isFold = (L, z) => !!(L.fold && L.fold[z]);
export const folded = z => { const L = layout(); return isFold(L, z) && L[z].tabs.length > 0; };
export const hasPanel = id => { const L = layout(); return ZONES.some(z => L[z].tabs.includes(id) && !isFold(L, z)); };   // 접힌 자리의 패널은 안 보이는 것으로 쳐요
export function foldZone(z, on = !folded(z), active) {
  const L = layout(); foldOf(L)[z] = !!on; if (active && L[z].tabs.includes(active)) L[z].active = active;
  save(L);
}
// 패널 모두 숨기기(그림만 크게): 켜는 동안 패널 하나를 잠깐 펼쳐 봐도 그대로예요. 끄면 켜기 전 모양으로 돌아와요
export const focusOn = () => !!layout().unfold;
export function toggleFocus() {
  const L = layout(), F = foldOf(L);
  if (L.unfold) { L.fold = L.unfold; delete L.unfold; }
  else { L.unfold = { ...F }; ZONES.forEach(z => { if (L[z].tabs.length) F[z] = true; }); }
  save(L);
}
export function togglePanel(id) {
  const L = layout(); let found = false;
  const fz = ZONES.find(z => L[z].tabs.includes(id) && isFold(L, z)); if (fz) return foldZone(fz, false, id);   // 접힌 자리의 패널은 펼쳐서 보여 줘요
  ZONES.forEach(z => { const i = L[z].tabs.indexOf(id); if (i >= 0) { found = true; L[z].tabs.splice(i, 1); if (L[z].active === id) L[z].active = L[z].tabs[0] || null; } });
  if (!found) { const home = ZONES.find(z => fresh()[z].tabs.includes(id)) || 'right'; L[home].tabs.push(id); L[home].active = id; }
  save(L);
}
function movePanel(id, to, before) {
  const L = layout();
  ZONES.forEach(z => { const i = L[z].tabs.indexOf(id); if (i >= 0) { L[z].tabs.splice(i, 1); if (L[z].active === id) L[z].active = L[z].tabs[0] || null; } });
  const i = before ? L[to].tabs.indexOf(before) : -1;
  if (i >= 0) L[to].tabs.splice(i, 0, id); else L[to].tabs.push(id);
  L[to].active = id; save(L);
}

let dragging = null;
const bodies = {};

export function renderDock(work, center) {
  const L = layout();
  const NAME = { left: '왼쪽', right: '오른쪽', bottom: '아래' };
  const zone = z => {
    const Z = L[z];
    // 접은 자리: 탭 이름만 얇은 줄에 남아요. 누르면 그 패널로 펼쳐져요
    if (Z.tabs.length && isFold(L, z)) { bodies[z] = null; return h('section.zone.' + z + '.folded', { 'data-zone': z, 'aria-label': NAME[z] + ' 패널 (접힘)' }, Z.tabs.map(id => h('button.fold-tab', { title: `${PANELS[id].title} 펼치기 (${NAME[z]} 자리)`, onclick: () => foldZone(z, false, id) }, PANELS[id].title))); }
    const el = h('section.zone.' + z + (Z.tabs.length ? '' : '.empty'), { 'data-zone': z, 'aria-label': NAME[z] + ' 패널' });
    el.style.setProperty('--size', Z.size + 'px');
    const bar = h('div.zone-tabs', { role: 'tablist' });
    Z.tabs.forEach(id => bar.append(h('button.zone-tab' + (id === Z.active ? '.on' : ''), {
      role: 'tab', 'aria-selected': String(id === Z.active), draggable: 'true', 'data-panel': id, title: '끌어서 다른 자리로 옮길 수 있어요',
      onclick: () => { Z.active = id; save(L); },
      ondragstart: e => { dragging = id; e.dataTransfer.setData('application/x-potato-panel', id); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => work.classList.add('dragging-panel')); },
      ondragend: () => { dragging = null; work.classList.remove('dragging-panel'); },
    }, PANELS[id].title)));
    const body = h('div.zone-body', { role: 'tabpanel' });
    bodies[z] = { el: body, id: Z.active };
    el.append(bar, body, h('div.zone-drop', null, '여기에 놓기'));
    el.addEventListener('dragover', e => { if (dragging) { e.preventDefault(); el.classList.add('over'); } });
    el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('over'); });
    el.addEventListener('drop', e => { if (!dragging) return; e.preventDefault(); const t = e.target.closest('.zone-tab'); movePanel(dragging, z, t && t.dataset.panel !== dragging ? t.dataset.panel : null); });
    return el;
  };
  const split = (z, dir) => h('div.split.' + dir + (L[z].tabs.length && !isFold(L, z) ? '' : '.empty'), {
    role: 'separator', 'aria-orientation': dir === 'v' ? 'vertical' : 'horizontal', title: '끌어서 넓이 바꾸기, 두 번 누르면 이 자리 접기',
    ondblclick: () => foldZone(z, true),
    onpointerdown: e => {
      const s0 = L[z].size, el = work.querySelector('.zone.' + z);
      drag(e, ev => {
        const d = z === 'left' ? ev.clientX - e.clientX : z === 'right' ? e.clientX - ev.clientX : e.clientY - ev.clientY;
        L[z].size = clamp(s0 + d, 160, z === 'bottom' ? 480 : 520); el.style.setProperty('--size', L[z].size + 'px'); dispatchEvent(new Event('resize'));
      }, () => { if (L[z].size !== s0) save(L); });   // 누르기만 했으면 다시 그리지 않아요 (두 번 누르기가 같은 경계에 닿게)
    },
  });
  work.replaceChildren(zone('left'), split('left', 'v'), h('div.mid', null, center, split('bottom', 'h'), zone('bottom')), split('right', 'v'), zone('right'));
  document.body.toggleAttribute('data-focus', !!L.unfold);   // 그림만 크게: 컷·영상 작업실 안쪽의 속성 칸도 접어요 (style.css)
  updatePanels(true);
}

let rendering = false;
export const isRendering = () => rendering;   // 다시 그리는 동안 생기는 초점 변화는 무시해요
export function updatePanels(force) {
  rendering = true; try { updatePanels0(force); } finally { rendering = false; }
}
function updatePanels0(force) {
  for (const z of ZONES) {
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
    const top = b.el.scrollTop; b.el.replaceChildren(); b.el.className = 'zone-body'; PANELS[b.id].render(b.el); b.el.scrollTop = top;
    b.el.panelKey = k;
    if (keep) { const again = [...b.el.querySelectorAll('[data-id]')].find(x => x.dataset.id === keep); if (again) again.focus({ preventScroll: true }); }
  }
}
