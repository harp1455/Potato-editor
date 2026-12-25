// 패널들: 어느 작업실에서든 같은 것을 써요. 어디에 붙일지는 dock.js가 정해요.
import { hosts } from './hosts.js';
import { h, icon, fmtKeys } from './dom.js';
import { state, commit, emit, canvasOf, layerOf, history, jump } from '../core/store.js';
import { run, canRun, keysOf, labOn } from '../core/cmd.js';
import { draw, drawSoon, adjQuick, view, ADJ, TONE, BLENDS, picked, pickLayer, layerMenuIds, editText, fontSel, myTextLooks, ADJ_LOOKS, myAdjLooks, applyLook, dropLook, bareView, adjThumbSrc, adjThumb, bgOn, grpOf, members, pickedGroup, pickGroup, renameGroup, groupFlag, groupShut, foldGroup, dropLayers } from '../rooms/image.js';
import { isText, retext, presetPatch, textScale } from '../rooms/paint.js';
import { isEl, editEl, elSec, reEl, EL_ICON, EL_NAME, FRAME_TEXT } from '../rooms/imgels.js';
import { TEXT_STYLES, SFX_PRESETS, LOOK_KEYS, drawLettering } from '../core/lettering.js';
import { settings } from '../core/settings.js';
import { askText, toast } from './overlay.js';
import { drag } from './dom.js';
import { showMenu, cmdItem } from './overlay.js';
import { cmd } from '../core/cmd.js';
import { binPanel } from './bin.js';
import { jobsPanel } from './aitools.js';
import { dubPanel } from './geminitools.js';
import { sfxPanel } from './sfxpanel.js';
import { advBox, adjBusy } from './adjpanel.js';
import { coverFitRow, isCoverLayer } from './coverfit.js';
import { aiPanel } from './aipanel.js';
import { showPanel } from './dock.js';
let propsN = 0;

const num = (label, value, step, on, unit) => {
  const i = h('input.num', { type: 'number', value, step, 'aria-label': label, onchange: () => { const v = parseFloat(i.value); if (!isNaN(v)) on(v); } });
  return h('label.field', null, h('span.field-name', null, label), i, unit && h('span.field-unit', null, unit));
};

// 레이어 효과 (8.x처럼): 그림 모양을 따라 외곽선·그림자·빛. 켜면 알맞은 처음 값으로 시작해요
const FX_DEF = { line: { w: 6, c: '#ffffff' }, shadow: { d: 10, a: 45, b: 10, c: '#000000', o: 0.6 }, glow: { r: 18, c: '#ffe08a', o: 0.9 } };
const FX_NAME = { line: '외곽선', shadow: '그림자', glow: '빛' };
function fxSec(l) {
  const F = l.fx || {}, ps = picked().filter(x => !isText(x)), all = ps.length ? ps : [l];
  const setFx = (k, v, label) => { all.forEach(x => { const f = { ...(x.fx || {}) }; if (v) f[k] = v; else delete f[k]; if (Object.keys(f).length) x.fx = f; else delete x.fx; }); commit(label); };
  const part = (k, fields) => { const on = !!F[k], v = F[k] || FX_DEF[k];
    const row = h('label.check', null, h('input', { type: 'checkbox', checked: on, 'aria-label': FX_NAME[k], onchange: e => setFx(k, e.target.checked ? { ...FX_DEF[k] } : null, FX_NAME[k] + (e.target.checked ? ' 켜기' : ' 끄기')) }), FX_NAME[k]);
    return [row, ...(on ? fields(v, (key, val) => setFx(k, { ...v, [key]: val }, FX_NAME[k])) : [])]; };
  const n = (label, v, key, set, unit, lim = [0, 200]) => num(label, v[key], 1, x => set(key, Math.max(lim[0], Math.min(lim[1], x))), unit);
  const c = (label, v, key, set) => h('label.field', null, h('span.field-name', null, label), h('input', { type: 'color', value: v[key], 'aria-label': label, onchange: e => set(key, e.target.value) }));
  return [h('h3.sec', null, '레이어 효과'),
    ...part('line', (v, set) => [h('div.field-row', null, n('굵기', v, 'w', set, 'px', [1, 120]), c('외곽선 색', v, 'c', set))]),
    ...part('shadow', (v, set) => [h('div.field-row', null, n('거리', v, 'd', set, 'px'), n('방향', v, 'a', set, '°', [-360, 360])), h('div.field-row', null, n('흐림', v, 'b', set, 'px'), c('그림자 색', v, 'c', set))]),
    ...part('glow', (v, set) => [h('div.field-row', null, n('크기', v, 'r', set, 'px', [1, 200]), c('빛 색', v, 'c', set))]),
    h('p.panel-note', null, '그림 모양을 따라 둘러요. 원본 그림은 그대로예요.')];
}

let lastClick = { id: null, t: 0 };
// 끌고 있는 레이어 줄 (목록 밖에 둬요: 끄는 사이 저장 등으로 목록을 다시 그려도 놓을 때 잊지 않게)
let dragIds = null; const layerDrag = e => !!dragIds && [...e.dataTransfer.types].includes('application/x-potato-layer');

export const PANELS = {
  // 컷 작업실: 작업실이 그리는 설정 칸과 요소 목록을 그대로 꽂아요 (key가 같으면 다시 붙이지 않아요)
  cutProps: { title: '속성', key: () => 'host' + (hosts.n || 0), render(el) { el.classList.add('host-body'); el.append(hosts.cutProps || h('p.empty', null, '컷 작업실을 열면 보여요.')); } },
  vidProps: { title: '속성', key: () => 'host' + (hosts.vn || 0), render(el) { el.classList.add('host-body'); el.append(hosts.vidProps || h('p.empty', null, '영상 작업실을 열면 보여요.')); } },
  cutEls: {
    title: '요소',
    actions: () => [['앞으로', 'cut.forward', 'up'], ['뒤로', 'cut.backward', 'down'], ['묶기', 'cut.group'], ['지우기', 'cut.delete', 'trash']].map(([t, id, ic]) => ic
      ? h('button.icon-btn.small', { title: `요소 ${t}`, 'aria-label': `요소 ${t}`, onclick: () => run(id) }, icon(ic))
      : h('button.pin-act', { title: (cmd(id) || {}).title || t, onclick: () => run(id) }, t)),
    key: () => 'host' + (hosts.n || 0), render(el) { el.classList.add('host-body'); el.append(hosts.cutEls || h('p.empty', null, '')); } },
  media: binPanel,
  sfx: sfxPanel,
  layers: {
    title: '레이어',
    // 늘 보이는 레이어 칸의 머리 줄 단추
    actions: () => [['새 빈 레이어', 'layer.new', 'plus'], ['위로', 'layer.up', 'up'], ['아래로', 'layer.down', 'down'], ['묶기', 'layer.group'], ['합치기', 'layer.mergeDown'], ['지우기', 'layer.delete', 'trash']].map(([t, id, ic]) => ic
      ? h('button.icon-btn.small', { title: /레이어/.test(t) ? t : `레이어 ${t}`, 'aria-label': /레이어/.test(t) ? t : `레이어 ${t}`, onclick: () => run(id) }, icon(ic))
      : h('button.pin-act', { title: (cmd(id) || {}).title || t, onclick: () => run(id) }, t)),
    render(el) {
      const c = canvasOf();
      if (!c) return el.append(h('p.empty', null, '그림판을 열면 레이어가 보여요.'));
      if (!c.layers.length) el.append(h('p.empty', null, '레이어가 없어요. 보관함에서 그림을 올려 보세요.'));
      const ps = picked(), G = pickedGroup(), list = h('div.layer-list', { role: 'listbox', 'aria-label': '레이어', 'aria-multiselectable': 'true' });
      // 끌어서 순서 바꾸기 (8.x처럼): 놓는 줄의 위쪽 절반이면 그 위로, 아래쪽 절반이면 그 아래로. 함께 고른 레이어를 끌면 다 같이 옮겨져요
      // 묶음 줄의 아래쪽 절반에 놓으면 그 묶음 안으로, 묶음 속 레이어 옆에 놓으면 그 묶음으로, 묶이지 않은 레이어 옆에 놓으면 묶음 밖으로
      const mark = (row, up) => { document.querySelectorAll('.layer-list .layer').forEach(r => { r.style.boxShadow = ''; }); if (row) row.style.boxShadow = up ? 'inset 0 2px 0 var(--potato)' : 'inset 0 -2px 0 var(--potato)'; };
      const badge = t => h('span', { style: 'flex:none;font-size:calc(10.5px*var(--fs,1));color:var(--faint);padding:0 3px;border:1px solid var(--line);border-radius:3px' }, t);
      const dnd = (row, ids, ref, gid) => ({ draggable: 'true',
        ondragstart: e => { dragIds = ids(); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('application/x-potato-layer', dragIds[0]); } catch (_) { /* 순서만 바꿔요 */ } row().style.opacity = '.5'; },
        ondragend: () => { dragIds = null; row().style.opacity = ''; mark(null); },
        ondragover: e => { if (!layerDrag(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; const r = row().getBoundingClientRect(); mark(row(), e.clientY < r.top + r.height / 2); },
        ondrop: e => {
          if (!layerDrag(e)) return; e.preventDefault(); e.stopPropagation(); const r = row().getBoundingClientRect(), up = e.clientY < r.top + r.height / 2, got = dragIds; dragIds = null; mark(null);
          dropLayers(got, ref, gid, up);
        } });
      const rowOf = (l, inG) => {
        const on = ps.includes(l); let row = null;
        return row = h('div.layer' + (on ? '.on' : '') + (l.visible ? '' : '.off'), { role: 'option', 'aria-selected': String(on), tabindex: '0', 'data-id': l.id, title: '끌어서 순서를 바꿔요. Ctrl을 누르고 누르면 여러 개, Shift는 이어서 골라요.', style: inG ? 'padding-left:22px' : null,
          onclick: e => {
            // 누를 때마다 목록을 다시 그리기 때문에, 두 번 누르기는 시간으로 직접 재요
            if (e.ctrlKey || e.metaKey || e.shiftKey) { lastClick = { id: null, t: 0 }; return pickLayer(l.id, e.shiftKey ? 'range' : 'add'); }   // Ctrl은 넣고 빼기, Shift는 이어서
            const twice = lastClick.id === l.id && Date.now() - lastClick.t < 450; lastClick = { id: l.id, t: Date.now() };
            if (twice && e.target.closest('.layer-name')) return isText(l) ? editText(l) : isEl(l) && (l.el.type === 'bubble' || FRAME_TEXT.includes(l.el.kind)) ? editEl(l) : rename(e.target.closest('.layer-name'), l);   // 글자·말풍선 레이어는 그림판에서 바로 고쳐요
            if (state.project.sel !== l.id || ps.length > 1) pickLayer(l.id, 'one');
          },
          onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { if (!ps.includes(l) || ps.length > 1) pickLayer(l.id, 'one'); } },
          oncontextmenu: e => { e.preventDefault(); if (!ps.includes(l)) pickLayer(l.id, 'one'); showMenu(layerMenuIds().map(id => id === '-' ? '-' : cmdItem(cmd(id))), e.clientX, e.clientY); },
          ...dnd(() => row, () => (ps.includes(l) ? ps : [l]).map(x => x.id), l.id, null),
        },
          h('button.icon-btn.small', { title: l.visible ? '숨기기' : '보이기', 'aria-label': l.visible ? '숨기기' : '보이기', onclick: e => { e.stopPropagation(); l.visible = !l.visible; commit(l.visible ? '레이어 보이기' : '레이어 숨기기'); } }, icon(l.visible ? 'eye' : 'eyeOff', 14)),
          l.clip ? h('span', { title: '클리핑: 바로 아래 레이어가 그려진 곳에만 보여요', style: 'flex:none;color:var(--dim);margin:0 -2px 0 6px' }, '↳') : null,
          l.adjLayer ? h('span.layer-thumb.adj-thumb', { title: '보정 레이어: 아래 레이어 전체에 보정을 입혀요' }, '◐') : h('img.layer-thumb', { src: state.thumbs.get(l.mediaId) || '', alt: '', draggable: 'false' }),
          isText(l) ? h('span', { title: '글자 레이어 (두 번 누르면 고쳐요)', style: 'flex:none;display:inline-grid;color:var(--dim)' }, icon('text', 12)) : null,
          isEl(l) ? h('span', { title: `${EL_NAME[l.el.type] || '요소'} 레이어 (속성에서 모양을 고쳐요)`, style: 'flex:none;display:inline-grid;color:var(--dim)' }, icon(EL_ICON[l.el.type] || 'shape', 12)) : null,
          h('span.layer-name', { title: isText(l) ? '두 번 눌러 글자 고치기' : isEl(l) && l.el.type === 'bubble' ? '두 번 눌러 대사 고치기' : '두 번 눌러 이름 바꾸기' }, l.name),
          l.opacity < 1 ? badge(Math.round(l.opacity * 100) + '%') : null, l.maskId ? badge('가림막') : null, l.blend ? badge('섞기') : null, l.lockA ? badge('투명 잠금') : null,
          l.ref ? badge('선화') : null,
          h('button.icon-btn.small' + (l.locked ? '.on' : ''), { title: l.locked ? '잠금 풀기' : '잠그기', 'aria-label': l.locked ? '잠금 풀기' : '잠그기', 'aria-pressed': String(l.locked), onclick: e => { e.stopPropagation(); l.locked = !l.locked; commit(l.locked ? '레이어 잠그기' : '잠금 풀기'); } }, icon('lock', 14)));
      };
      // 묶음 줄: 접기·펴기, 묶음째 보이기·잠그기, 누르면 묶음 전체를 골라요. 두 번 누르면 이름 바꾸기
      const headOf = g => {
        const ms = members(c, g.id), on = G === g, vis = ms.some(m => m.visible), lk = ms.every(m => m.locked), shut = groupShut(g.id); let row = null;
        return row = h('div.layer.layer-grp' + (on ? '.on' : '') + (vis ? '' : '.off'), { role: 'option', 'aria-selected': String(on), 'aria-expanded': String(!shut), tabindex: '0', 'data-gid': g.id, title: '누르면 묶음 전체를 골라요. 두 번 누르면 이름 바꾸기, 끌면 묶음째 옮겨요.', style: 'height:32px',
          onclick: e => {
            if (e.ctrlKey || e.metaKey || e.shiftKey) { lastClick = { id: null, t: 0 }; return pickGroup(g.id, 'add'); }
            const twice = lastClick.id === g.id && Date.now() - lastClick.t < 450; lastClick = { id: g.id, t: Date.now() };
            if (twice && e.target.closest('.layer-name')) return renameGroup(g);
            if (!on) pickGroup(g.id);
          },
          onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!on) pickGroup(g.id); } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.stopPropagation(); if ((e.key === 'ArrowLeft') !== shut) foldGroup(g.id); } },   // ← 접기, → 펴기 (그림판의 레이어가 움직이지 않게)
          oncontextmenu: e => { e.preventDefault(); if (!on) pickGroup(g.id); showMenu(layerMenuIds().map(id => id === '-' ? '-' : cmdItem(cmd(id))), e.clientX, e.clientY); },
          ...dnd(() => row, () => ms.map(x => x.id), null, g.id),
        },
          h('button.icon-btn.small', { title: shut ? '펼치기' : '접기', 'aria-label': shut ? `${g.name} 펼치기` : `${g.name} 접기`, onclick: e => { e.stopPropagation(); foldGroup(g.id); } }, h('span', { style: `display:inline-grid;transform:rotate(${shut ? 0 : 90}deg)` }, icon('chevron', 12))),
          h('button.icon-btn.small', { title: vis ? '묶음 숨기기' : '묶음 보이기', 'aria-label': vis ? '묶음 숨기기' : '묶음 보이기', onclick: e => { e.stopPropagation(); groupFlag(g.id, 'visible'); } }, icon(vis ? 'eye' : 'eyeOff', 14)),
          h('span', { style: 'flex:none;display:inline-grid;color:var(--dim)' }, icon('folder', 16)),
          h('span.layer-name', { title: '두 번 눌러 묶음 이름 바꾸기', style: 'font-weight:600' }, g.name), badge(String(ms.length)),
          g.op != null && g.op < 1 ? badge(Math.round(g.op * 100) + '%') : null,
          h('button.icon-btn.small' + (lk ? '.on' : ''), { title: lk ? '묶음 잠금 풀기' : '묶음 잠그기', 'aria-label': lk ? '묶음 잠금 풀기' : '묶음 잠그기', 'aria-pressed': String(lk), onclick: e => { e.stopPropagation(); groupFlag(g.id, 'locked'); } }, icon('lock', 14)));
      };
      let curG = null;
      [...c.layers].reverse().forEach(l => {
        const g = grpOf(c, l); if (!g) { curG = null; list.append(rowOf(l, false)); return; }
        if (curG !== g.id) { curG = g.id; list.append(headOf(g)); }
        if (!groupShut(g.id)) list.append(rowOf(l, true));
      });
      // 아래 칸 (8.x처럼): 고른 레이어의 불투명도·섞는 법을 여기서 바로. 함께 고른 레이어에 다 같이 입혀요
      const l = layerOf(), btn = (label, id, title) => h('button.btn.small', { title, disabled: !canRun(cmd(id)), onclick: () => run(id) }, label);
      // 묶음 전체를 골랐으면 불투명도는 묶음 불투명도예요 (묶음을 한 장처럼 흐리게: 묶음 속 레이어가 겹친 곳이 더 진해지지 않아요)
      const op0 = G ? (G.op != null ? G.op : 1) : l && l.opacity, opv = l && h('span.field-unit', null, Math.round(op0 * 100) + '%');
      const look = l && h('div', { style: 'display:grid;gap:4px;align-self:stretch;padding:6px 0 2px' },
        h('label.field', { title: G ? '묶음을 한 장처럼 흐리게 해요. 묶음 속 레이어 각각의 불투명도는 그대로예요.' : null }, h('span.field-name', null, G ? '묶음 불투명도' : '불투명도'), h('input.range', { type: 'range', min: 0, max: 100, value: Math.round(op0 * 100), 'aria-label': G ? '묶음 불투명도' : '불투명도',
          oninput: e => { if (G) G.op = e.target.value / 100; else ps.forEach(x => { x.opacity = e.target.value / 100; }); opv.textContent = e.target.value + '%'; draw(); }, onchange: () => { if (G && G.op >= 1) delete G.op; commit(G ? '묶음 불투명도' : '불투명도'); } }), opv),
        h('label.field', null, h('span.field-name', null, '섞는 법'), h('select.text', { 'aria-label': '섞는 법', onchange: e => { ps.forEach(x => { if (e.target.value) x.blend = e.target.value; else delete x.blend; }); commit('섞는 법'); } }, BLENDS.map(([v, t]) => h('option', { value: v, selected: (l.blend || '') === v }, t)))),
        h('div.btn-row', null, ps.length > 1 ? btn(G ? '묶음 합치기' : `고른 ${ps.length}개 합치기`, 'layer.mergePicked', G ? '묶음을 보이는 그대로 그림 한 장으로 합쳐요' : '고른 레이어를 보이는 그대로 그림 한 장으로 합쳐요') : btn('아래와 합치기', 'layer.mergeDown', '바로 아래 레이어와 그림 한 장으로 합쳐요 (붓 자국·흰칠을 그림에 굳힐 때)'),
          btn('모두 합치기', 'layer.mergeVisible', '보이는 레이어를 모두 그림 한 장으로 합쳐요'), c.layers.some(x => !x.visible) ? btn('모두 보이기', 'layer.showAll', '숨긴 레이어를 모두 보이게 해요') : null),
        G ? null : h('div.btn-row', null, btn(l.clip ? '클리핑 풀기' : '클리핑', 'layer.clip', `바로 아래 레이어가 그려진 곳에만 보이게 해요 (${fmtKeys(keysOf('layer.clip'))}). 삐져나오지 않게 색이나 그림자를 입힐 때 써요`), btn(l.lockA ? '투명 잠금 풀기' : '투명 잠금', 'layer.lockA', `이미 그려진 곳에만 칠해지게 해요 (${fmtKeys(keysOf('layer.lockA'))}). 그리기 레이어에서 써요`)),
        h('div.btn-row', null, G ? null : btn('묶기', 'layer.group', `고른 레이어를 한 묶음으로 (${fmtKeys(keysOf('layer.group'))}). 그림판에서 누르면 묶음째 골라지고 같이 움직여요`), ps.some(x => x.group) ? btn('묶음 풀기', 'layer.ungroup', `묶음을 풀어요 (${fmtKeys(keysOf('layer.ungroup'))}). 레이어는 그대로 남아요`) : null, G ? btn('이름 바꾸기', 'layer.renameGroup', '묶음 이름을 바꿔요') : null));
      if (el.classList.contains('pin-body')) { const rows = look ? [...look.querySelectorAll(':scope > .btn-row')] : []; el.append(list, ...(rows.length ? [h('div.pin-foot', null, ...rows)] : [])); return; }   // 늘 보이는 레이어 칸: 목록 + 합치기·묶음 단추 (불투명도·섞는 법은 속성 칸)   // 오른쪽 아래에 늘 보이는 레이어: 목록만 (불투명도·섞는 법은 속성 칸, 묶기·합치기는 머리 줄)
      el.append(list, ...(look ? [look] : [h('p.panel-note', null, '레이어를 누르면 골라져요. Ctrl을 누르고 누르면 여러 개, Shift는 이어서 골라요. 끌어서 순서를 바꾸고, 여러 개를 골라 Ctrl+G로 묶어요.')]), h('div.panel-foot', null,
        h('button.icon-btn', { title: '레이어 위로', 'aria-label': '레이어 위로', onclick: () => run('layer.up') }, icon('up')),
        h('button.icon-btn', { title: '레이어 아래로', 'aria-label': '레이어 아래로', onclick: () => run('layer.down') }, icon('down')),
        h('span.grow'),
        h('button.icon-btn', { title: '레이어 지우기', 'aria-label': '레이어 지우기', onclick: () => run('layer.delete') }, icon('trash'))));
    },
  },
  props: {
    title: '속성',
    key: () => (adjBusy() ? 'drag' : ++propsN), patch: () => adjBusy(),   // 곡선·레벨을 끄는 동안은 그대로 두고, 그 밖에는 늘 새로 그려요
    render(el) {
      const c = canvasOf(), l = layerOf();
      if (!c) return el.append(h('p.empty', null, '고른 것의 값이 여기 보여요.'));
      if (!l) {
        return el.append(h('h3.sec', null, '그림판'),
          h('label.field', null, h('span.field-name', null, '이름'), h('input.text', { type: 'text', value: c.name, 'aria-label': '그림판 이름', onchange: e => { c.name = e.target.value.trim() || c.name; commit('그림판 이름 바꾸기'); } })),
          h('div.field-row', null, num('가로', c.w, 1, v => { c.w = Math.max(1, Math.round(v)); commit('그림판 크기'); }, 'px'), num('세로', c.h, 1, v => { c.h = Math.max(1, Math.round(v)); commit('그림판 크기'); }, 'px')),
          h('div.btn-row', null, h('button.btn.small', { title: '그림과 레이어를 같이 키우거나 줄여요 (절반·2배·긴 쪽 1080 등)', onclick: () => run('canvas.size') }, '그림 크기…'), h('button.btn.small', { title: '기준 자리를 정해 여백을 붙이거나 잘라요 (1:1·4:5 여백 맞추기)', onclick: () => run('canvas.extend') }, '캔버스 크기…'), h('button.btn.small', { title: '남길 곳을 끌어서 잘라요 (C)', onclick: () => run('tool.crop') }, '자르기'), h('button.btn.small', { title: `기울어진 그림을 똑바로: 수평이어야 할 선을 따라 그어요 (${fmtKeys(keysOf('canvas.level'))})`, onclick: () => run('canvas.level') }, '수평 맞추기')),
          h('label.field', { title: '그림 뒤에 깔리는 색이에요. 여백을 붙이거나 투명한 곳이 있을 때 보여요.' }, h('span.field-name', null, '바탕색'),
            h('input', { type: 'checkbox', checked: bgOn(c), 'aria-label': '바탕색 깔기', onchange: e => { c.bg = e.target.checked ? settings.get('padColor') || '#ffffff' : 'transparent'; commit(e.target.checked ? '바탕색 깔기' : '바탕색 없애기'); } }),
            bgOn(c) ? h('input', { type: 'color', value: c.bg, 'aria-label': '바탕색', onchange: e => { c.bg = e.target.value; settings.set('padColor', e.target.value); commit('바탕색'); } }) : h('span.field-unit', null, '투명')),
          h('p.panel-note', null, '그림 전체 보정은 보정 탭에 있어요.'));
      }
      if (l.adjLayer) el.append(h('h3.sec', null, '보정 레이어'), h('p.panel-note', null, '이 레이어 아래에 있는 레이어 전체에 보정을 입혀요. 값은 보정 탭에서 바꾸고, 불투명도로 진하기를 정해요. 묶음 안에 두면 그 묶음에만 입혀요.'), h('div.btn-row', null, h('button.btn.small', { onclick: () => showPanel('adjust') }, '보정 탭 열기')));
      if (isText(l)) el.append(...textSec(c, l).filter(Boolean));   // 빈 칸(null)이 글자로 찍히지 않게
      else if (isEl(l)) el.append(...elSec(c, l));   // 말풍선·도형·카메라 틀·효과음: 컷 작업실의 요소 칸과 같은 값들
      else if (l.text) el.append(h('p.panel-note', null, '예전 판에서 넣은 글자라 그림으로 되어 있어요. 고치려면 지우고 글자 도구(T)로 새로 넣어 주세요.'));
      const op = h('input.range', { type: 'range', min: '0', max: '100', value: Math.round(l.opacity * 100), 'aria-label': '불투명도',
        oninput: e => { l.opacity = e.target.value / 100; opv.textContent = e.target.value + '%'; draw(); }, onchange: () => commit('불투명도') });
      const opv = h('span.field-unit', null, Math.round(l.opacity * 100) + '%');
      el.append(h('h3.sec', null, '위치와 크기'),
        h('div.field-row', null, num('X', l.x, 1, v => { l.x = Math.round(v); commit('위치'); }, 'px'), num('Y', l.y, 1, v => { l.y = Math.round(v); commit('위치'); }, 'px')),
        h('div.field-row', null, num('크기', +(l.scale * (isEl(l) ? l.ek || 1 : 1) * 100).toFixed(1), 1, v => { l.scale = Math.min(50, Math.max(0.01, v / 100)) / (isEl(l) ? l.ek || 1 : 1); if (isText(l)) retext(l.id, {}, '글자 크기 바꾸기', true); else if (isEl(l)) reEl(l.id, {}, '크기 바꾸기', { fold: true }); else commit('크기'); }, '%'), num('회전', l.rot, 1, v => { l.rot = v; commit('회전'); }, '°')),
        h('h3.sec', null, '보이기'),
        h('label.field', null, h('span.field-name', null, '불투명도'), op, opv),
        ...(() => { const G = pickedGroup(); if (!G) return []; const gv = h('span.field-unit', null, Math.round((G.op != null ? G.op : 1) * 100) + '%');
          return [h('label.field', { title: '묶음을 한 장처럼 흐리게 해요. 묶음 속 레이어 각각의 불투명도는 그대로예요.' }, h('span.field-name', null, '묶음 불투명도'), h('input.range', { type: 'range', min: 0, max: 100, value: Math.round((G.op != null ? G.op : 1) * 100), 'aria-label': '묶음 불투명도',
            oninput: e => { G.op = e.target.value / 100; gv.textContent = e.target.value + '%'; draw(); }, onchange: () => { if (G.op >= 1) delete G.op; commit('묶음 불투명도'); } }), gv)]; })(),
        h('label.field', null, h('span.field-name', null, '섞는 법'), h('select.text', { 'aria-label': '섞는 법', onchange: e => { if (e.target.value) l.blend = e.target.value; else delete l.blend; commit('섞는 법'); } }, BLENDS.map(([v, t]) => h('option', { value: v, selected: (l.blend || '') === v }, t)))));
      if (isCoverLayer(l)) el.append(h('h3.sec', null, '흰칠 넓히기·흐리게'), coverFitRow(), h('p.panel-note', null, '여유는 가린 곳 바깥으로 흰칠을 넓혀요. 흐리게는 바깥 경계만 부드럽게 해요. 언제든 0으로 돌리면 처음 흰칠 그대로예요.'));   // 8.x의 윤곽 여유·부드럽게
      if (!isText(l) && !l.adjLayer) el.append(...fxSec(l));   // 레이어 효과 (외곽선·그림자·빛)
    },
  },
  adjust: {
    title: '보정',
    key: () => (adjBusy() ? 'drag' : ++propsN), patch: () => adjBusy(),
    render(el) {
      const c = canvasOf(), l = layerOf();
      if (!c) return el.append(h('p.empty', null, '그림판을 열면 밝기·대비 같은 보정을 여기서 해요.'));
      const t = l || c, whole = !l, pre = whole ? '전체 ' : '';
      if (l && (isText(l) || isEl(l))) return el.append(h('p.empty', null, '글자·말풍선 레이어는 보정하지 않아요. 그림 레이어를 고르거나, 아무것도 안 고르면 그림 전체를 보정해요.'));
      const all = [...(whole ? ADJ.filter(a => a[0] !== 'blur') : ADJ), ...TONE];
      const slider = ([k, label, min, max]) => {
        const v = (t.adj && t.adj[k]) || 0, out = h('span.field-unit', null, String(v));
        return h('label.field', null, h('span.field-name.w', null, label), h('input.range', { type: 'range', min, max, value: v, 'aria-label': pre + label,
          oninput: e => { (t.adj || (t.adj = {}))[k] = +e.target.value; out.textContent = e.target.value; adjQuick(true); drawSoon(); },
          onchange: () => { adjQuick(false); if (t.adj && !Object.values(t.adj).some(Boolean)) delete t.adj; commit(pre + '보정: ' + label); } }), out);
      };
      // 기본 다섯 가지와 프리셋만 펼쳐 두고, 나머지는 접어 둬요
      const BASIC = ['bright', 'contrast', 'sat', 'temp', 'sharp'];
      const moreOpen = settings.get('adjMoreOpen') === true;
      el.append(h('h3.sec', null, whole ? '그림 전체 보정' : `'${l.name || '레이어'}' 보정`),
        ...BASIC.map(k => all.find(a => a[0] === k)).filter(Boolean).map(slider),
        ...adjTools(t),
        h('details.sec-fold', { open: moreOpen, ontoggle: e => { if (e.target.open !== moreOpen) settings.set('adjMoreOpen', e.target.open); } }, h('summary', null, '더 많은 보정'),
          ...all.filter(a => !BASIC.includes(a[0])).map(slider), ...advBox(t, pre)),
        h('button.btn.small', { disabled: !t.adj, onclick: () => { if (whole) { delete c.adj; commit('전체 보정 처음으로'); } else run('layer.resetAdj'); } }, pre + '보정 처음으로'),
        h('p.panel-note', null, whole ? '아무것도 안 고르면 모든 레이어 위에 한 번에 입혀져요. 레이어를 고르면 그 레이어만 보정해요.' : '보정은 원본 그림을 바꾸지 않아요. 언제든 값을 되돌릴 수 있어요.'));
    },
  },
  ai: aiPanel,
  history: {
    title: '기록',
    render(el) {
      // 그림판이 여럿이면 다른 그림판에서 한 일에 그 그림판 이름을 흐리게 붙여요 (이미지 작업실의 Ctrl+Z는 지금 그림판 것만 되돌려요)
      const cs = state.project.canvases, where = it => { const id = cs.length > 1 && it.cv && it.cv.length === 1 && it.cv[0] !== state.project.activeCanvas ? it.cv[0] : null, c = id && cs.find(c => c.id === id); return c ? h('span', { style: 'color:var(--faint)' }, ' · ' + c.name) : null; };
      el.append(h('div.hist-list', { role: 'listbox', 'aria-label': '작업 기록' }, history.items.map((it, i) => h('button.hist' + (i === history.at ? '.on' : '') + (i > history.at ? '.future' : ''), { role: 'option', 'aria-selected': String(i === history.at), onclick: () => jump(i),
        oncontextmenu: e => { e.preventDefault(); showMenu([{ label: '여기로 돌아가기', disabled: i === history.at, run: () => jump(i) }, '-', cmdItem(cmd('edit.undo')), cmdItem(cmd('edit.redo'))].filter(Boolean), e.clientX, e.clientY); } }, it.label, where(it)))));
      const on = el.querySelector('.hist.on'); if (on) on.scrollIntoView({ block: 'nearest' });
    },
  },
  dub: { ...dubPanel, shown: () => labOn('dub') },
  jobs: jobsPanel,
};

// 글자 레이어 칸 (컷 작업실의 글자 칸과 같아요): 바꿀 때마다 글자를 다시 구워요. 적는 동안은 그림판에 바로 보여요
function textSec(c, l) {
  const e = l.text, set = (patch, label) => retext(l.id, patch, label);
  const num = (label, k, step = 1, lim = {}) => { const i = h('input.num', { type: 'number', value: Math.round((e[k] ?? lim.def ?? 0) * 100) / 100, step, min: lim.min, max: lim.max, 'aria-label': label, onchange: () => { const v = parseFloat(i.value); if (!isNaN(v)) set({ [k]: Math.min(lim.max ?? 1e6, Math.max(lim.min ?? -1e6, v)) }, label); } }); return h('label.field', null, h('span.field-name.w', null, label), i); };
  const chk = (label, k) => h('label.check', null, h('input', { type: 'checkbox', checked: !!e[k], onchange: ev => set({ [k]: ev.target.checked }, label) }), label);
  const col = (label, k, def) => h('label.field', null, h('span.field-name.w', null, label), h('input', { type: 'color', value: e[k] || def, 'aria-label': label, onchange: ev => set({ [k]: ev.target.value }, label) }));
  const pick = (label, k, opts, def) => h('label.field', null, h('span.field-name.w', null, label), h('select.text', { 'aria-label': label, onchange: ev => set({ [k]: ev.target.value }, label) }, opts.map(([v, t]) => h('option', { value: v, selected: (e[k] || def) === v }, t))));
  const thumb = (st, i) => { const cv = h('canvas'), g = cv.getContext('2d'), p = st.p || st.props || {}; cv.width = 112; cv.height = 64; const smp = { id: 'th' + i, text: st.text || '가나', color: '#111111', sc: '#ffffff', bold: true, ...p, size: 40, sw: p.size ? Math.round((p.sw || 0) * 40 / p.size) : p.sw ?? 3, sw2: p.size ? Math.round((p.sw2 || 0) * 40 / p.size) : p.sw2 || 0, vert: false, arc: p.arc ? 30 : 0 }; g.translate(56, 32); g.scale(0.9, 0.9); try { drawLettering(g, smp, 0, 0); } catch (_) { /* 견본만 비어요 */ } return cv; };
  const ta = h('textarea.text.area', { rows: 3, 'aria-label': '글자', value: e.text || '',
    oninput: () => { view.live = { id: l.id, e: { ...l.text, text: ta.value }, f: textScale(l) }; draw(); },
    onchange: async () => { const v = ta.value; if (!v.trim()) { view.live = null; draw(); toast('글자를 비우려면 레이어를 지워 주세요.'); ta.value = e.text; return; } await set({ text: v }, '글자 고치기'); if (view.live && view.live.id === l.id) view.live = null; draw(); },
    onblur: () => { if (ta.value === (e.text || '') && view.live && view.live.id === l.id) { view.live = null; draw(); } } });   // 적다가 처음대로 되돌렸으면 미리 보기만 거둬요
  const mine = myTextLooks();
  return [h('h3.sec', null, '글자'),
    h('div.bub-grid.txt-grid', { role: 'group', 'aria-label': '글자 모양' }, [...TEXT_STYLES, ...SFX_PRESETS].map((st, i) => h('button.bub-pre', { title: st.n + (st.text ? ' (효과음)' : ''), 'aria-label': st.n + ' 글자 모양', onclick: () => set(presetPatch(c, st), '글자 모양') }, thumb(st, i)))),
    h('label.stack', null, h('span.field-name', null, '글자'), ta),
    h('div.btn-row', null, h('button.btn.small', { title: '그림판 위에서 바로 고쳐요 (Enter, 글자를 두 번 누르기)', onclick: () => editText(l) }, '그 자리에서 고치기'), h('button.btn.small', { title: `제미나이로 번역하거나 더 짧게·자연스럽게 다듬어요. 후보 셋 중에 골라요 (${fmtKeys(keysOf('layer.aiText')) || '레이어 메뉴'})`, onclick: () => run('layer.aiText') }, 'AI로 번역·다듬기…')),
    h('div.field-row', null, num('크기', 'size', 1, { min: 4, max: 1200 }), h('label.field', null, h('span.field-name.w', null, '글꼴'), fontSel(e.font, v => set({ font: v }, '글꼴')))),
    h('div.field-row', null, col('글자색', 'color', '#111111'), chk('굵게', 'bold')),
    h('div.field-row', null, chk('기울임', 'italic'), chk('세로쓰기', 'vert')),
    h('div.field-row', null, pick('정렬', 'align', [['center', '가운데'], ['left', '왼쪽'], ['right', '오른쪽']], 'center'), num('진하기 %', 'op', 5, { min: 0, max: 100, def: 100 })),
    h('div.field-row', null, num('줄 간격', 'lh', 0.05, { min: 0.6, max: 3, def: 1.3 }), num('글자 간격', 'sp', 1, { min: -40, max: 200 })),
    h('details.sec-fold', { open: true }, h('summary', null, '테두리와 색'),
      h('div.field-row', null, num('테두리', 'sw', 1, { min: 0, max: 80 }), col('테두리색', 'sc', '#ffffff')),
      h('div.field-row', null, num('바깥 테두리', 'sw2', 1, { min: 0, max: 80 }), col('바깥색', 'sc2', '#111111')),
      h('div.field-row', null, chk('색 번짐', 'fillGrad'), e.fillGrad ? col('끝 색', 'fill2', '#ffb300') : h('span')),
      e.fillGrad ? pick('번지는 방향', 'gradDir', [['v', '위에서 아래로'], ['h', '왼쪽에서 오른쪽으로']], 'v') : null),
    h('details.sec-fold', { open: !!(e.glow || e.shA || e.boxOn) }, h('summary', null, '후광·그림자·배경 띠'),
      h('div.field-row', null, num('후광', 'glow', 5, { min: 0, max: 100 }), col('후광 색', 'glowColor', '#ffe25c')),
      h('div.field-row', null, num('그림자 %', 'shA', 5, { min: 0, max: 100 }), col('그림자 색', 'shColor', '#000000')),
      e.shA ? h('div.field-row', null, num('거리', 'shDist', 1, { min: 0, max: 60, def: 6 }), num('번짐', 'shBlur', 1, { min: 0, max: 60, def: 12 })) : null,
      h('div.field-row', null, chk('배경 띠', 'boxOn'), e.boxOn ? col('띠 색', 'boxColor', '#000000') : h('span')),
      e.boxOn ? h('div.field-row', null, num('띠 진하기', 'boxA', 5, { min: 0, max: 100, def: 65 }), num('띠 여백', 'boxPad', 5, { min: 0, max: 120, def: 30 })) : null),
    h('details.sec-fold', { open: !!(e.jit || e.grow || e.skew || e.rough || e.arc || e.ext) }, h('summary', null, '효과음 모양'),
      h('div.field-row', null, num('흔들림', 'jit', 5, { min: 0, max: 100 }), num('점점 크게', 'grow', 5, { min: -80, max: 80 })),
      h('div.field-row', null, num('기울기', 'skew', 2, { min: -45, max: 45 }), num('거칠게', 'rough', 5, { min: 0, max: 100 })),
      h('div.field-row', null, num('휘기', 'arc', 5, { min: -100, max: 100 }), num('입체', 'ext', 2, { min: 0, max: 60 })),
      e.ext ? h('div.field-row', null, num('입체 방향', 'extAng', 15, { min: 0, max: 360 }), col('입체 색', 'extColor', '#111111')) : null,
      h('div.btn-row', null, h('button.btn.small', { title: '흔들림과 거친 모양을 다르게 뽑아요', onclick: () => set({ seed: 1 + Math.floor(Math.random() * 9999) }, '다르게 흔들기') }, '다르게 흔들기'))),
    h('h3.sec', null, '내 모양 (컷 작업실과 같이 써요)'),
    mine.length ? h('div.bub-grid.txt-grid', { role: 'group', 'aria-label': '내 글자 모양' }, mine.map((st, i) => h('button.bub-pre', { title: st.name, 'aria-label': st.name + ' 글자 모양', onclick: () => set(presetPatch(c, st), '글자 모양') }, thumb(st, 'my' + i)))) : null,
    h('div.btn-row', null, h('button.btn.small', { title: '지금 글자의 글꼴·색·테두리·꾸밈을 이름 붙여 저장해요. 컷 작업실의 글자에도 쓸 수 있어요.', onclick: async () => { const name = await askText('내 모양 이름', '기본 글자', '저장'); if (!name) return; const props = {}; [...LOOK_KEYS, 'rot'].forEach(k => { if (e[k] !== undefined) props[k] = e[k]; }); settings.set('cutStyles', [...(settings.get('cutStyles') || []).filter(x => !(x.type === 'text' && x.name === name)), { name, type: 'text', props }]); emit(); toast(`'${name}' 모양을 저장했어요.`); } }, '지금 모양 저장'))];
}

// 보정 도우미 줄 (8.x 고급 보정처럼): 자동 보정·누르고 원본 보기, 보정 복사·붙여넣기·다른 그림판에도, 프리셋 견본
function adjTools(t) {
  const looksOpen = settings.get('adjLooksOpen') !== false;   // 접어 두면 다음에도 접힌 채로
  const btn = (label, id, title) => h('button.btn.small', { title, disabled: !canRun(cmd(id)), onclick: () => run(id) }, label);
  const off = () => bareView(false);
  const hold = h('button.btn.small', { title: '누르고 있는 동안 보정 전 그림을 보여 줘요 (\\ 글쇠를 누르고 있어도 돼요)', onpointerdown: e => { e.preventDefault(); bareView(true); addEventListener('pointerup', off, { once: true }); addEventListener('pointercancel', off, { once: true }); }, onpointerleave: off }, '누르고 원본 보기');
  const many = state.project.canvases.length > 1;
  const grid = h('div.bub-grid', { role: 'group', 'aria-label': '보정 프리셋', style: 'grid-template-columns:repeat(3,1fr)' }), mine = myAdjLooks(), all = [...ADJ_LOOKS.map(([n, a]) => ({ n, a })), ...mine.map((x, i) => ({ n: x.name, a: x.v, i }))];
  const cvs = all.map(L => { const c = h('canvas', { width: 120, height: 80 }); grid.append(h('button.bub-pre', { style: 'background:var(--well);color:var(--dim)', title: L.i == null ? `'${L.n}' 보정을 넣어요` : `'${L.n}' (내 프리셋). 오른쪽 단추로 지워요`, 'aria-label': L.n + ' 보정 프리셋', onclick: () => applyLook(L.a, L.n), oncontextmenu: L.i == null ? null : e => { e.preventDefault(); showMenu([{ label: `'${L.n}' 프리셋 지우기`, run: () => dropLook(L.i) }], e.clientX, e.clientY); } }, c, h('span', { style: 'display:block;font-size:calc(11px*var(--fs,1));line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 3px' }, L.n))); return c; });
  let filled = false; const fill = () => { if (filled) return; filled = true; adjThumbSrc(t).then(src => { if (src) all.forEach((L, i) => adjThumb(cvs[i], src, L.a)); }).catch(() => {}); };
  const box = h('details.sec-fold', { open: looksOpen, ontoggle: e => { if (e.target.open !== looksOpen) settings.set('adjLooksOpen', e.target.open); if (e.target.open) fill(); } }, h('summary', null, '보정 프리셋'), grid,
    h('div.btn-row', null, btn('지금 보정을 프리셋으로 저장', 'layer.adjSave', '지금 보정 값을 이름 붙여 저장해요. 다른 그림판·다른 작업에서도 써요.')));
  if (looksOpen) fill();
  return [h('div.btn-row', null, btn('자동 보정', 'layer.autoAdj', '가장 어두운 곳과 밝은 곳을 찾아 고르게 맞춰요'), hold),
    h('div.btn-row', null, btn('보정 복사', 'layer.copyAdj', '이 보정 값을 복사해요'), btn('붙여넣기', 'layer.pasteAdj', '복사한 보정 값을 고른 것에 넣어요'), many ? btn('다른 그림판 모두에', 'layer.adjToAll', '같은 보정을 열린 그림판 모두에 넣어요 (같은 캐릭터 여러 장의 색감 맞추기)') : null),
    box];
}

function rename(span, l) {
  const i = h('input.text', { type: 'text', value: l.name, 'aria-label': '레이어 이름' });
  let fin = false;
  const done = ok => { if (fin) return; fin = true; if (ok && i.value.trim() && i.value.trim() !== l.name) { l.name = i.value.trim(); commit('레이어 이름 바꾸기'); } else emit(); };
  i.addEventListener('keydown', e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); e.stopPropagation(); });
  i.addEventListener('blur', () => done(true));
  span.replaceWith(i); i.focus(); i.select();
}

// 곡선(채널별)·레벨·색깔별·효과·필터 파일·색 맞추기는 adjpanel.js에 있어요
