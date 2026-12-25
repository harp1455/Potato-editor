// 위에 뜨는 것들: 메뉴, 대화 창, 알림, 명령 찾기
import { menuOf, isAi } from './menus.js';
import { logErr, takeDetail } from '../core/errlog.js';
import { h, icon, fmtKeys } from './dom.js';
import { cmds, canUse, keysOf, run, roomOf, awayRoom, ROOM_NAMES, blind, whyNot } from '../core/cmd.js';
import { settings } from '../core/settings.js';
import { hold } from '../core/store.js';

let openMenu = null, menuBack = null;   // menuBack = 방금 닫은 메뉴를 연 단추 (메뉴에서 연 창을 닫으면 초점을 여기로 돌려요)
export function closeMenu() { if (openMenu) { menuBack = { el: openMenu.owner, at: Date.now() }; openMenu.remove(); openMenu = null; document.querySelectorAll('.mb-item.on').forEach(b => b.classList.remove('on')); } }

// items: [{ label, keys, run, disabled, checked } | '-' | { head } | { label, sub: [items] }]. sub = 옆으로 펼치는 작은 메뉴 (▸)
function fillMenu(m, items) {
  items.forEach(it => {
    if (it === '-') return m.append(h('div.menu-sep'));
    if (it.head) return m.append(h('div.menu-head', null, it.head));
    if (it.sub) {   // 마우스를 올리거나 누르면 펼쳐져요. 키보드는 → 나 Enter로 열고 ← 로 닫아요
      const off = !it.peek && !it.sub.some(x => x.run && !x.disabled), why = off ? (it.sub.find(x => x.why) || {}).why : '';   // 다 꺼진 작은 메뉴도 마우스를 올리면 먼저 할 일을 알려요 (검수 57)
      const b = h('button.menu-item.menu-more' + (it.peek ? '.menu-away' : ''), { role: 'menuitem', 'aria-haspopup': 'menu', 'aria-expanded': 'false', disabled: off, title: why || null, onclick: () => subMenu(m, b, it.sub, true), onpointerenter: () => subMenu(m, b, it.sub) },
        h('span.menu-check'), h('span.menu-label', null, it.label), h('span.menu-keys', null, '▸'));
      return m.append(b);
    }
    const b = h('button.menu-item', { role: 'menuitem', disabled: !!it.disabled, title: it.disabled && it.why ? it.why : null, onclick: () => { closeMenu(); it.run(); }, onpointerenter: () => subLater(m) },   // 흐린 줄은 왜 못 쓰는지 마우스를 올리면 보여요
      h('span.menu-check', null, it.checked ? '✓' : ''), h('span.menu-label', null, it.label), h('span.menu-keys', null, it.keys ? fmtKeys(it.keys) : ''));
    m.append(b);
  });
}
const subOf = m => m.querySelector(':scope > .menu');
function subClose(m) { const s = subOf(m); if (s) { s.owner.setAttribute('aria-expanded', 'false'); s.remove(); } }
// 다른 줄로 옮겨 가면 조금 기다렸다 닫아요 (펼친 메뉴로 비스듬히 옮겨 가는 동안 닫히지 않게)
function subLater(m) { clearTimeout(m.subT); m.subT = setTimeout(() => { const s = subOf(m); if (s && !s.matches(':hover') && !s.owner.matches(':hover')) subClose(m); }, 250); }
function subMenu(m, b, items, focus) {
  if (b.disabled) return; let s = subOf(m);
  if (!s || s.owner !== b) {
    subClose(m); s = h('div.menu.menu-sub', { role: 'menu' }); s.owner = b; fillMenu(s, items); m.append(s); b.setAttribute('aria-expanded', 'true');
    const r = b.getBoundingClientRect(), w = s.getBoundingClientRect();
    s.style.left = (r.right + w.width + 2 <= innerWidth ? r.right + 2 : Math.max(4, r.left - w.width - 2)) + 'px';
    s.style.top = Math.max(4, Math.min(r.top - 5, innerHeight - w.height - 4)) + 'px';
  }
  if (focus) { const first = s.querySelector(':scope > .menu-item:not(:disabled)'); if (first) first.focus({ preventScroll: true }); }
}
export function showMenu(items, x, y, owner) {
  closeMenu();
  const m = h('div.menu', { role: 'menu' }); m.owner = owner && owner.focus ? owner : null;
  fillMenu(m, items);
  document.body.append(m);
  if (owner || lastKeyboard) { const first = m.querySelector('.menu-item:not(:disabled)'); if (first) first.focus({ preventScroll: true }); }
  // 메뉴 줄에서 연 메뉴는 늘 메뉴 줄 바로 아래에 열고, 길면 그 안에서 굴려요 (메뉴 이름을 덮지 않아서 다시 눌러 닫거나 옆 메뉴로 옮겨 갈 수 있게)
  const bar = owner && owner.classList && owner.classList.contains('mb-item');
  if (bar) m.style.maxHeight = Math.max(120, innerHeight - y - 4) + 'px';
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + 'px';
  m.style.top = (bar ? y : Math.max(4, Math.min(y, innerHeight - r.height - 4))) + 'px';
  m.addEventListener('keydown', e => {
    const box = e.target.closest('.menu') || m, a = document.activeElement, bs = [...box.querySelectorAll(':scope > .menu-item:not(:disabled)')], i = bs.indexOf(a);   // 펼친 작은 메뉴 안에서는 그 안에서만 오르내려요
    if (/^(Arrow|Enter$|Home$|End$)/.test(e.key)) e.stopPropagation();   // 메뉴를 고르는 키가 작업실 단축키(영상의 ← → ↑ ↓·Home·End 등)로 가서 메뉴를 닫지 않게
    if (/^Arrow(Down|Up)$/.test(e.key) && box === m) subClose(m);   // 키보드로 다른 줄로 가면 펼친 작은 메뉴는 닫아요
    if (e.key === 'ArrowDown') { e.preventDefault(); (bs[i + 1] || bs[0]).focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (bs[i - 1] || bs[bs.length - 1]).focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); const t = e.key === 'Home' ? bs[0] : bs[bs.length - 1]; if (t) t.focus(); }
    else if (e.key === 'ArrowRight' && a && a.classList.contains('menu-more')) { e.preventDefault(); a.click(); }
    else if (e.key === 'ArrowLeft' && box !== m) { e.preventDefault(); const o = box.owner; subClose(m); o.focus(); }
    else if (e.key === 'Escape') { closeMenu(); if (owner) owner.focus(); }
  });
  openMenu = m;
  return m;
}
export const cmdItem = c => ({ label: c.title, keys: blind(c) ? '' : c.showKeys ? c.showKeys() : keysOf(c.id), run: () => run(c.id), disabled: !canUse(c), why: whyNot(c), checked: c.checked && c.checked() });   // 다른 작업실 것을 몰래 고치는 명령은 꺼요 (canUse). 그 키는 이 작업실에서 다른 일을 해서 적지 않아요
// 메뉴는 어디에 초점이 있든 Esc로 닫혀요. 키보드로 열었으면 첫 줄을 붙잡아 화살표로 고를 수 있어요
let lastKeyboard = false;
addEventListener('keydown', e => { lastKeyboard = true; if (e.key === 'Escape' && openMenu) { e.preventDefault(); e.stopPropagation(); const s = document.activeElement && document.activeElement.closest('.menu-sub'); if (s && openMenu.contains(s)) { subClose(openMenu); s.owner.focus(); } else closeMenu(); } }, true);   // 펼친 작은 메뉴 안이면 그것만 닫아요
addEventListener('pointerdown', () => { lastKeyboard = false; }, true);
document.addEventListener('pointerdown', e => { if (openMenu && !openMenu.contains(e.target) && !e.target.closest('.mb-item')) closeMenu(); }, true);
addEventListener('blur', closeMenu);

// ---- 알림 ----
let toastBox = null;
let onErrClick = null, whereFn = null;
export const setErrUi = (open, where) => { onErrClick = open; whereFn = where; };
const toastWhere = () => { try { return whereFn ? whereFn() : ''; } catch (_) { return ''; } };
// 알림 상자: 처음 알림을 띄울 때 한 번 만들어요. 알림이 생기거나 사라지면 자리를 다시 봐요
const toastsBox = () => {
  if (!toastBox) { toastBox = h('div.toasts', { role: 'status', 'aria-live': 'polite' }); document.body.append(toastBox); new MutationObserver(placeToasts).observe(toastBox, { childList: true }); }
  return toastBox;
};
// 창이 떠 있으면 알림을 창과 겹치지 않는 자리로 옮겨요 (창의 확인·취소를 가리거나 누름을 가로채지 않게, 검수 20):
// 늘 자리(아래) → 창 아래 빈 곳 → 창 위 빈 곳 → 창 옆 빈 곳(아래쪽) → 모두 다 놓을 곳이 없으면 가장 새 알림 하나만 한 줄로:
// 창 아래·위 빈 곳 → 창 제목 줄 안 (확인·취소와 ×는 가리지 않아요). 가려진 오류 알림은 그동안 시간이 가지 않고 기다려요 (검수 20)
export function placeToasts() {
  if (!toastBox) return;
  const s = toastBox.style; s.top = s.bottom = s.left = s.width = s.transform = s.justifyItems = ''; toastBox.classList.remove('tuck', 'cover');
  for (const t of toastBox.children) delete t.dataset.more;
  const box = [...document.querySelectorAll('.dlg-back > .dlg')].at(-1); if (!box || !toastBox.childElementCount) return;
  const r = box.getBoundingClientRect(), need = toastBox.offsetHeight + 8, below = innerHeight - r.bottom;
  if (below >= need + 40) return;   // 늘 자리(아래에서 40px)여도 창과 겹치지 않아요
  if (below >= need) { s.bottom = Math.max(4, (below - need + 8) / 2) + 'px'; return; }
  if (r.top >= need) { s.bottom = 'auto'; s.top = Math.max(4, (r.top - need + 8) / 2) + 'px'; return; }
  const right = innerWidth - r.right >= r.left, w = Math.min(520, (right ? innerWidth - r.right : r.left) - 16);
  if (w >= 240) { s.width = w + 'px'; s.transform = 'none'; s.justifyItems = right ? 'start' : 'end'; s.left = (right ? r.right + 8 : r.left - 8 - w) + 'px'; return; }
  // 가장 새 알림 하나만 한 줄로 (기다리는 알림 수는 앞에 '+2'처럼). 이것이 사라지거나 창을 닫으면 다음 것이 보여요.
  // 알림 몸은 누름을 받지 않고 단추만 받아서, 창의 탭·칸·제목을 가로채지 않아요 (작은 창에서 알림이 여럿일 때 창 안을 덮던 것, 검수 20). 오류 알림은 눌러서 오류 기록을 열 수 있어요
  toastBox.classList.add('tuck');
  const wait = toastBox.querySelectorAll(':scope > .toast:not(.out)').length - 1; if (wait > 0) toastBox.lastElementChild.dataset.more = '+' + wait;
  const one = toastBox.offsetHeight + 8;
  if (below >= one || r.top >= one) { s.width = Math.min(520, innerWidth - 16) + 'px'; if (below >= one) s.bottom = Math.max(4, (below - one + 8) / 2) + 'px'; else { s.bottom = 'auto'; s.top = Math.max(4, (r.top - one + 8) / 2) + 'px'; } return; }   // 창 아래·위에 한 줄 놓을 곳이 있으면 창 밖에
  // 창 제목 줄 안: 제목 글자 오른쪽 빈 곳에 두고, 좁으면 제목 위에 (그때는 오류 알림도 누름을 받지 않아요)
  const head = box.querySelector(':scope > .dlg-head'), hr = head && head.offsetHeight ? head.getBoundingClientRect() : null, shut = hr && head.querySelector(':scope > .icon-btn'), h2 = hr && head.querySelector('h2');
  const end = (shut ? shut.getBoundingClientRect().left : r.right) - 8;
  let from = r.left + 8; if (h2 && h2.textContent) { const g = document.createRange(); g.selectNodeContents(h2); from = Math.max(from, g.getBoundingClientRect().right + 16); }
  if (end - from < 220) { from = r.left + 8; toastBox.classList.add('cover'); }   // 제목 옆이 좁으면 제목 위에 (제목은 누르는 곳이 아니에요)
  const x = Math.max(4, from), tw = Math.max(120, Math.min(520, end - x)); s.bottom = 'auto'; s.transform = 'none'; s.justifyItems = 'end'; s.left = x + 'px'; s.width = tw + 'px';
  s.top = (hr ? Math.max(2, hr.top + (hr.height - toastBox.offsetHeight) / 2) : 4) + 'px';   // 제목 줄이 없는 창(명령 찾기 등)은 화면 맨 위
}
addEventListener('resize', () => placeToasts());
// 방금 뜬 단추 달린 알림의 단추로 가요 (키보드로도 '그래도 새로 넣기' 같은 단추를 누르게, 검수 71). 없으면 false
export const actToast = () => (toastBox ? [...toastBox.querySelectorAll('.toast.act:not(.busy):not(.out) .toast-act')].at(-1) || null : null);
export function focusActToast() { const b = actToast(); if (b) b.focus(); return !!b; }
// act = { label, run }: 알림 끝에 붙는 단추 하나 (예: '저장', '다른 폴더 고르기'). 단추가 있으면 조금 더 오래 떠 있어요
export function toast(text, kind = '', act = null) {
  toastsBox();
  // 오류는 화면을 막지 않아요: 기록에 남기고, 짧은 알림만 잠깐 보여요. 알림을 누르면 오류 기록이 열려요
  if (kind === 'err') logErr(toastWhere(), text, takeDetail(text));
  const same = kind + '|' + text; for (const o of toastBox.children) if (o.same === same) { o.remove(); break; }   // 같은 알림이 떠 있으면 새것 하나만
  const t = h('div.toast' + (kind ? '.' + kind : '') + (act ? '.act' : '') + (act && act.drop ? '.pass' : ''), kind === 'err' ? { role: 'button', tabindex: '0', title: '눌러서 오류 기록 보기', onclick: () => { t.remove(); if (onErrClick) onErrClick(); }, onkeydown: e => { if (e.target === t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); t.click(); } } } : null, h('span.toast-text', null, text),
    act && h('button.toast-act', { onclick: e => { e.stopPropagation(); t.remove(); act.run(); },
      // 알림 단추에서 누른 Enter·Space는 이 단추 몫이에요 (영상 작업실의 Space 재생 같은 단축키로 새지 않게). Esc는 알림만 닫아요
      onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); t.remove(); } } }, act.label));
  t.same = same; toastBox.append(t); while (toastBox.querySelectorAll('.toast.err').length > 3) toastBox.querySelector('.toast.err').remove();
  // 사라질 때 120ms 아래로 내려가며 흐려져요 (움직임을 끈 때는 바로)
  const leave = () => { if (!t.isConnected) return; if (document.documentElement.hasAttribute('data-calm')) return t.remove(); t.classList.add('out'); setTimeout(() => t.remove(), 120); };
  // 떠 있을 때 (긴 글은 읽을 시간을 더 줘요). 마우스를 올려 두거나 키보드로 단추에 가 있으면 멈추고, 단추 달린 알림은 창이 떠 있는 동안에도 멈춰요
  // (창을 닫은 뒤에도 누를 수 있게, 검수 71). 멈췄다 다시 가면 적어도 2.5초는 더 보여요
  let left = Math.min(15000, (kind === 'err' ? 5000 : 3200) + (act ? 3000 : 0) + Math.max(0, String(text).length - 30) * 55), held = false;
  const tick = () => {
    if (!t.isConnected) return;
    if (t.matches(':hover') || t.contains(document.activeElement) || (act && document.querySelector('.dlg-back')) || (kind === 'err' && !t.getClientRects().length)) held = true;   // 오류 알림은 한 줄로 접혀 가려진 동안 기다려요 (검수 20)
    else { if (held) { held = false; left = Math.max(left, 2500); } left -= 250; }
    if (left <= 0) leave(); else setTimeout(tick, 250);
  };
  setTimeout(tick, 250);
  // act.drop = 그림판을 가리지 않는 알림 (같은 그림 알림 등): 단추 말고는 누름이 밑으로 지나가고, 그림판(이미지·컷)을 누르면 사라져요
  if (act && act.drop) { const off = e => { if (!t.isConnected) { removeEventListener('pointerdown', off, true); return; } if (!t.contains(e.target) && e.target.closest && e.target.closest('.viewport-wrap')) { removeEventListener('pointerdown', off, true); leave(); } }; addEventListener('pointerdown', off, true); }
}

// ---- 대화 창 ----
const OPEN = new Set();   // 떠 있는 창들 (닫힐 때 초점을 돌려줄 곳을 서로 넘겨요)
// guard() = ×·Esc·바깥 누르기로 닫기 전에 물어요 (false면 닫지 않아요: 올리는 중 등). outside = 창 바깥을 눌러도 닫을지 (큰 작업 창은 잘못 눌러 닫히지 않게 끄기도 해요)
export function dialog({ title, body, buttons = [], wide = false, onClose, dismiss = true, guard = null, outside = dismiss }) {
  let prev = document.activeElement;
  if ((!prev || prev === document.body) && menuBack && menuBack.el && menuBack.el.isConnected && Date.now() - menuBack.at < 1500) prev = menuBack.el;   // 메뉴 줄('파일' 등)에서 연 창: 메뉴 항목은 사라졌으니 닫으면 그 메뉴 이름 단추로
  const box = h('div.dlg' + (wide ? '.wide' : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-label': title || '' });
  const back = h('div.dlg-back', null, box);
  const fit = new ResizeObserver(() => placeToasts());   // 창 크기가 바뀌면 알림 자리도 다시 봐요
  // 닫을 때 초점은 창을 연 곳으로. 다만 이 창이 새 창(확인 창 등)을 열고 닫히면 초점은 새 창에 그대로 두고, 새 창이 닫힐 때 이 창을 연 곳으로 가게 넘겨요 (메뉴 → 창 → 확인 창)
  const me = { box, get prev() { return prev; }, set prev(v) { prev = v; } };
  const close = v => {
    if (!back.isConnected) return; const a = document.activeElement, mine = !a || a === document.body || box.contains(a);
    back.remove(); fit.disconnect(); placeToasts(); document.removeEventListener('keydown', onKey, true); OPEN.delete(me);
    for (const o of OPEN) if (o.prev && box.contains(o.prev)) o.prev = prev;
    if (mine && prev && prev.focus) prev.focus(); if (onClose) onClose(v);
  };
  OPEN.add(me);
  const shut = () => { if (!guard || guard() !== false) close(); };
  const onKey = e => {
    const top = [...document.querySelectorAll('.dlg-back')].at(-1) === back; if (!top) return;   // 겹쳐 뜬 창은 맨 위 것만
    if (e.key === 'Escape' && dismiss) { e.stopPropagation(); e.preventDefault(); shut(); }
    else if (e.key === 'Tab') { const fs = [...box.querySelectorAll('button, input, select, textarea, [tabindex]')].filter(x => !x.disabled && x.tabIndex >= 0 && x.offsetParent !== null); if (!fs.length) return; const a = document.activeElement, first = fs[0], last = fs.at(-1); if (!box.contains(a) || (e.shiftKey && a === first) || (!e.shiftKey && a === last)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); } }
  };
  if (title || dismiss) box.append(h('div.dlg-head', null, h('h2', null, title || ''), dismiss && h('button.icon-btn', { title: '닫기', 'aria-label': '닫기', onclick: () => shut() }, icon('close'))));
  box.append(h('div.dlg-body', null, body));
  if (buttons.length) box.append(h('div.dlg-foot', null, buttons.map(b => h('button.btn' + (b.primary ? '.primary' : '') + (b.danger ? '.danger' : ''), { onclick: () => { if (!b.run || b.run() !== false) close(b.value); } }, b.label))));
  if (dismiss && outside) back.addEventListener('pointerdown', e => { if (e.target === back) shut(); });
  document.addEventListener('keydown', onKey, true);
  document.body.append(back); fit.observe(box);
  const f = box.querySelector('[autofocus]') || [...box.querySelectorAll('.dlg-body input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=range]), .dlg-body textarea')].find(x => !x.disabled && x.offsetParent !== null) || box.querySelector('.btn.primary') || box.querySelector('button');   // 꺼지거나 숨은 칸은 건너뛰어요 (초점이 창 밖에 남지 않게)
  if (f) f.focus();
  return { el: box, close };
}
export const confirmBox = (title, text, okLabel = '확인', danger = false) => new Promise(res => {
  dialog({ title, body: h('p.dlg-text', null, text), onClose: v => res(!!v), buttons: [{ label: '취소' }, { label: okLabel, primary: !danger, danger, value: true }] });
});

// ---- 명령 찾기 (Ctrl+K) ----
export function palette() {
  const input = h('input.pal-input', { type: 'text', placeholder: '하고 싶은 일을 적어 보세요. 예: 내보내기, 배경 지우기', 'aria-label': '명령 찾기' });
  const listEl = h('div.pal-list', { role: 'listbox' });
  let items = [], at = 0;
  const d = dialog({ title: '명령 찾기', body: h('div.pal', null, input, listEl) });
  d.el.classList.add('pal-dlg');
  const draw = () => {
    const q = input.value.trim().toLowerCase().replace(/\s+/g, '');
    items = cmds().filter(c => c.title && !c.nopal && (!q || (c.title + (c.menu || '') + (c.words || '')).toLowerCase().replace(/\s+/g, '').includes(q)));
    // 지금 작업실 것 → 어디서나 쓰는 것 → 다른 작업실 것 차례로, 그 안에서는 지금 할 수 있는 것부터 ('글자'를 찾으면 이 작업실의 글자 도구가 먼저)
    const room = settings.get('room'), rank = c => { const r = roomOf(c); return (r === room ? 0 : r || awayRoom(c) ? 4 : 2) + (canUse(c) ? 0 : 1); };
    items = items.map((c, i) => [c, i, rank(c)]).sort((a, b) => a[2] - b[2] || a[1] - b[1]).map(x => x[0]);
    at = Math.min(at, Math.max(0, items.length - 1));
    const place = c => { const m = menuOf(c, room); return m || (isAi(c) ? 'AI 칸' : String(c.id).startsWith('tool.') ? '도구' : ''); };
    const where = c => { const r = awayRoom(c) || roomOf(c); return r && r !== room ? `${ROOM_NAMES[r] || r} 작업실` : place(c); };   // 다른 작업실 것은 어디서 하는지 같이 보여요
    listEl.replaceChildren(...items.map((c, i) => h('button.pal-item' + (i === at ? '.on' : ''), { role: 'option', disabled: !canUse(c), title: whyNot(c) || null, onclick: () => { d.close(); run(c.id); } },
      h('span.pal-menu', null, where(c)), h('span.pal-title', null, c.title), h('span.menu-keys', null, blind(c) ? '' : fmtKeys(c.showKeys ? c.showKeys() : keysOf(c.id))))));   // 다른 작업실 키는 여기서 다른 일을 해서 적지 않아요
    if (!items.length) listEl.append(h('p.empty', null, '맞는 명령이 없어요. 다른 말로 찾아보세요.'));
    const on = listEl.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('input', () => { at = 0; draw(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(items.length - 1, at + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, at - 1); draw(); }
    else if (e.key === 'Enter') {   // 이 Enter가 새로 뜬 창의 단추(닫기·저장·불러오기)나 글 칸으로 넘어가 또 눌리지 않게 막아요 (글 넣기 창과 같게)
      e.preventDefault(); e.stopPropagation();
      if (items[at] && canUse(items[at])) { d.close(); run(items[at].id); }
      else if (items[at]) { const w = whyNot(items[at]); toast(w ? `지금은 쓸 수 없어요. ${w}` : '지금은 쓸 수 없는 명령이에요.'); }   // 흐린 명령을 고르면 왜 못 쓰는지 알려요
    }
  });
  draw(); input.focus();
}

export const askText = (title, value = '', okLabel = '확인') => new Promise(res => {
  const i = h('input.text.wide', { type: 'text', value, 'aria-label': title, autofocus: true });
  let out = null;
  const d = dialog({ title, body: i, onClose: () => res(out), buttons: [{ label: '취소' }, { label: okLabel, primary: true, run: () => { out = i.value.trim() || null; } }] });
  // Enter로 닫으면 초점이 창을 연 단추로 돌아가요. 그 Enter가 그 단추를 또 누르지 않게 막아요 (같은 창이 다시 뜨지 않게)
  i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); out = i.value.trim() || null; d.close(); } });
  i.focus(); i.select();
});

// 오래 걸리는 일의 진행 알림. set(글)으로 바꾸고 done(글)으로 끝내요.
// o.stop = true면 '멈추기' 단추가 붙어요. 그때 b.ai를 제미나이 요청의 opt로 넘기면 멈추기와 '다시 하는 중' 글까지 이어져요. b.stopped = 멈췄는지
export function busy(text, { stop = false } = {}) {
  toastsBox();
  const ctl = new AbortController(), say = h('span.toast-text', null, text); let now = text;
  const halt = () => { if (ctl.signal.aborted) return; btn.disabled = true; say.textContent = '멈추는 중이에요.'; ctl.abort(); };
  const btn = stop ? h('button.toast-act', { onclick: halt }, '멈추기') : null;
  const t = h('div.toast.busy' + (stop ? '.act' : ''), null, say, btn), free = stop ? hold({ title: text, stop: halt }) : hold(); toastBox.append(t);   // 도는 동안 되돌리기를 쉬어요
  const show = s => { if (!ctl.signal.aborted) say.textContent = s; };
  return { set: s => { now = s; show(s); }, get stopped() { return ctl.signal.aborted; }, ai: { signal: ctl.signal, onRetry: s => show(s || now) }, done: (s, kind) => { free(); t.remove(); if (s) toast(s, kind); } };
}
