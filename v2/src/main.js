import { h, icon, fmtKeys } from './ui/dom.js';
import { settings } from './core/settings.js';
import { addCmd, cmds, cmd, run, handleKey, keysOf, keyName, setErrHandler } from './core/cmd.js';
import { state, canvasOf, tidyMedia, gcBlobs, boot, onChange, onTick, emit, commit, undo, redo, canUndo, canRedo, saveNow, setSaveErrHandler, setHeldHandler, setOtherTabHandler, newProject, openProject, listProjects, deleteProject, isBlank, recentIds, setRecentOrder, renameProject, copyProject, idb, uid, ensureBitmap, held } from './core/store.js';
import { showMenu, closeMenu, cmdItem, toast, dialog, confirmBox, palette, busy, setErrUi, askText } from './ui/overlay.js';
import { errLog, errClear, errText, logErr, noteDetail } from './core/errlog.js';
import { renderDock, updatePanels, isRendering, togglePanel, hasPanel, resetLayout, layout, folded, foldZone, focusOn, toggleFocus } from './ui/dock.js';
import { PANELS } from './ui/panels.js';
import { imageRoom, registerImageCmds, setMenuItem, openMedia, flatten } from './rooms/image.js';
import { cutRoom, registerCutCmds, renderPage } from './rooms/cut.js';
import { registerBinCmds, importInto } from './ui/bin.js';
import { batchRoom, registerBatchCmds } from './rooms/batch.js';
import { videoRoom, registerVideoCmds, addScenes } from './rooms/video.js';
import { registerGeminiCmds } from './ui/geminitools.js';
import { registerVsubCmds } from './ui/vsub.js';
import { characterRoom, registerCharCmds } from './rooms/character.js';
import { naiAccount } from './api/nai.js';
import { registerAiCmds, packsPane, jobChip } from './ui/aitools.js';
import { registerNaiTools } from './ui/naitools.js';
import { linkState, startWatch, stopWatch, sendOut } from './core/link.js';
import { download, fromDrop, expandItems, setOpener, isZip, isJob } from './core/files.js';
import { costOf, money, totals, krw } from './core/cost.js';
import { registerLiquify, makeField, stroke, warp } from './ui/liquify.js';
import { preamble, check, generate, buildBody, buildInteraction, speak, animate, SAFETY_CATEGORIES, usageLog, usageClear } from './api/gemini.js';

const VERSION = typeof __VERSION__ === 'string' ? __VERSION__ : 'dev';
const ROOMS = [imageRoom, cutRoom, videoRoom, characterRoom, batchRoom];
const roomOf = () => ROOMS.find(r => r.id === settings.get('room')) || imageRoom;
const MENUS = ['파일', '편집', '보기', '레이어', '고르기', '컷', '영상', 'AI', '도구', '작업실', '도움말'];

let live = null;      // 지금 가운데에 떠 있는 작업실
const els = {};

// ---------- 명령 ----------
function registerCmds() {
  addCmd({ id: 'file.new', title: '새 작업…', menu: '파일', keys: 'Ctrl+Alt+N', words: '만들기 이름 페이지 크기 웹툰', run: () => newDialog() });
  addCmd({ id: 'file.projects', title: '작업 목록…', menu: '파일', keys: 'Ctrl+Shift+O', words: '열기 최근 이름 바꾸기 복제 저장 공간', run: projectsDialog });
  addCmd({ id: 'file.nextProject', title: '바로 전 작업으로', menu: '파일', keys: 'Ctrl+Tab', words: '최근 작업 바꾸기 탭', run: () => cycle(1) });
  addCmd({ id: 'file.prevProject', title: '최근 작업을 거꾸로', menu: null, keys: 'Ctrl+Shift+Tab', words: '최근 작업 바꾸기 탭', run: () => cycle(-1) });
  addCmd({ id: 'file.renameProject', title: '이 작업 이름 바꾸기…', menu: null, words: '작업 이름', run: async () => { const n = await askText('작업 이름 바꾸기', state.project.name, '바꾸기'); if (n) { await renameProject(state.project.id, n); loadRecent(); } } });
  addCmd({ id: 'file.copyProject', title: '이 작업 복제해서 열기 (번역판·수정판)', menu: null, words: '사본 복사 작업 번역', run: async () => { if (held()) return toast('지금 하는 일이 끝난 뒤에 복제할 수 있어요.', 'err'); const was = state.project.name, q = await copyProject(state.project.id, uniqName(was + ' 사본', (await listProjects()).map(x => x.name))); if (q && await switchTo(q.id)) toast(`'${q.name}'${eul(q.name)} 열었어요. 원래 작업은 작업 목록에 그대로 있고, 그림 파일은 두 작업이 함께 써요.`); } });
  registerImageCmds();
  registerBinCmds();
  registerAiCmds(() => settingsDialog('packs'));
  registerNaiTools();
  registerLiquify();
  registerCharCmds();
  registerGeminiCmds();
  registerVsubCmds();
  registerVideoCmds();
  registerCutCmds();
  registerBatchCmds();
  // 작업을 파일로: 백업 ZIP(그림까지 통째로)으로 남기고, 다른 컴퓨터나 나중에 들여와요. 8.x 작업 파일은 새 작업으로 가져와요
  addCmd({ id: 'file.backup', title: '이 작업 백업…', menu: '파일', group: 'import', words: '내보내기 저장 zip 옮기기 작업 파일', run: () => backup([state.project.id]) });
  addCmd({ id: 'file.backupAll', title: '모든 작업 백업…', menu: '파일', group: 'import', words: '내보내기 저장 zip 옮기기 전체', run: () => backup(null) });
  addCmd({ id: 'file.restore', title: '백업 들여오기…', menu: '파일', group: 'import', words: '불러오기 열기 zip 옮기기 되살리기 복원', run: () => pickJobs('.zip,application/zip') });
  addCmd({ id: 'file.import8', title: '8.x 작업 파일 가져오기…', menu: '파일', group: 'import', words: '예전 작업 옮기기 json 열기', run: () => pickJobs('.json,application/json') });
  addCmd({ id: 'file.save', title: '지금 저장', menu: '파일', keys: 'Ctrl+S', run: async () => { if (await saveNow()) toast('저장했어요. 평소에는 고칠 때마다 알아서 저장돼요. 파일로 따로 남기려면 파일 메뉴의 이 작업 백업을 써요.'); else toast('저장하지 못했어요. 저장 공간이 모자라거나 막혀 있을 수 있어요. 파일 메뉴의 \'이 작업 백업\'으로 작업을 파일로 따로 남겨 두세요. (' + state.saveErr + ')', 'err'); } });
  addCmd({ id: 'edit.undo', title: '되돌리기', menu: '편집', keys: 'Ctrl+Z', enabled: canUndo, run: undo });
  addCmd({ id: 'edit.redo', title: '다시 하기', menu: '편집', keys: 'Ctrl+Shift+Z', enabled: canRedo, run: redo });
  addCmd({ id: 'app.settings', title: '설정…', menu: '편집', keys: 'Ctrl+,', run: () => settingsDialog() });
  addCmd({ id: 'view.palette', title: '명령 찾기…', menu: '보기', keys: 'Ctrl+K', words: '검색 찾기', run: palette });
  addCmd({ id: 'view.rooms', title: '화면 방식: 작업실 나누기', menu: '보기', group: 'mode', checked: () => settings.get('layoutMode') === 'rooms', run: () => settings.set('layoutMode', 'rooms') });
  addCmd({ id: 'view.single', title: '화면 방식: 한 화면에 모두', menu: '보기', group: 'mode', checked: () => settings.get('layoutMode') === 'single', run: () => settings.set('layoutMode', 'single') });
  Object.entries(PANELS).forEach(([id, p]) => addCmd({ id: 'panel.' + id, title: p.title + ' 패널', menu: '보기', group: 'panel', checked: () => hasPanel(id), run: () => togglePanel(id) }));
  addCmd({ id: 'view.resetLayout', title: '패널 배치 처음으로', menu: '보기', group: 'panel', run: () => { resetLayout(); toast('이 화면의 패널 배치를 처음 모양으로 돌렸어요.'); } });
  // 자리 접기: 탭은 그대로 두고 자리만 접어요. 작업실마다 따로 기억해요 (8.x의 왼쪽 패널·오른쪽 속성 칸 켜고 끄기)
  const hasTabs = z => () => layout()[z].tabs.length > 0;
  addCmd({ id: 'view.focus', title: '패널 모두 숨기기 (그림만 크게)', menu: '보기', group: 'fold', keys: 'Ctrl+\\', words: '집중 모드 넓게 접기 펼치기 전체', checked: focusOn, run: () => { const on = !focusOn(); toggleFocus(); if (on) toast(`패널을 모두 접었어요. ${fmtKeys(keysOf('view.focus'))}를 한 번 더 누르거나 가장자리의 패널 이름을 누르면 다시 펼쳐져요.`); } });
  addCmd({ id: 'view.foldLeft', title: '왼쪽 자리 접기', menu: '보기', group: 'fold', words: '패널 숨기기 펼치기', enabled: hasTabs('left'), checked: () => folded('left'), run: () => foldZone('left') });
  addCmd({ id: 'view.foldRight', title: '오른쪽 자리 접기', menu: '보기', group: 'fold', words: '패널 숨기기 펼치기 속성', enabled: hasTabs('right'), checked: () => folded('right'), run: () => foldZone('right') });
  addCmd({ id: 'view.foldBottom', title: '아래 자리 접기', menu: '보기', group: 'fold', words: '패널 숨기기 펼치기', enabled: hasTabs('bottom'), checked: () => folded('bottom'), run: () => foldZone('bottom') });
  addCmd({ id: 'view.status', title: '아래 상태 줄', menu: '보기', group: 'fold', words: '상태 표시줄 숨기기', checked: () => settings.get('statusBar') !== false, run: () => settings.set('statusBar', settings.get('statusBar') === false) });
  ROOMS.forEach((r, i) => addCmd({ id: 'room.' + r.id, title: r.title + ' 작업실', menu: '작업실', keys: 'Alt+' + (i + 1), checked: () => settings.get('room') === r.id, run: () => settings.set('room', r.id) }));
  addCmd({ id: 'view.full', title: '전체 화면', menu: '보기', keys: 'F11', checked: () => !!document.fullscreenElement, run: async () => { const T = window.__TAURI__; try { if (T && T.window) { const w = T.window.getCurrentWindow(); await w.setFullscreen(!(await w.isFullscreen())); } else if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch (_) { toast('전체 화면으로 바꾸지 못했어요.', 'err'); } } });
  addCmd({ id: 'help.guide', title: '사용법', menu: '도움말', keys: 'F1', run: helpDialog });
  addCmd({ id: 'help.changes', title: '업데이트 기록', menu: '도움말', run: () => { const u = 'https://github.com/harp1455/Potato-editor/releases', T = window.__TAURI__; if (T && T.opener && T.opener.openUrl) T.opener.openUrl(u); else window.open(u, '_blank', 'noopener'); } });
  addCmd({ id: 'file.tidy', title: '안 쓰는 그림 정리', menu: '파일', words: '용량 청소 붓 그리기 임시 저장 공간', run: async () => { const b = busy('안 쓰는 그림을 찾는 중이에요.'), r = await tidyMedia(), g = await gcBlobs().catch(() => ({ n: 0, bytes: 0 })), n = r.n + g.n, mb = ((r.bytes + g.bytes) / 1048576).toFixed(1); b.done(n ? `안 쓰는 그림과 조각 ${n}개를 지워 ${mb}MB를 비웠어요. 보관함에 보이는 그림과 되돌리기에 필요한 그림은 그대로예요.` : '지울 것이 없어요. 보관함에서 뺀 그림이나 붓으로 그린 흔적 같은 안 쓰는 그림은 켤 때와 작업을 지울 때도 저절로 정리돼요.'); } });
  addCmd({ id: 'help.errors', title: '오류 기록…', menu: '도움말', words: '로그 log 에러 거절', run: errDialog });
  addCmd({ id: 'help.plan', title: '2.0에서 달라지는 것', menu: '도움말', run: planDialog });
  addCmd({ id: 'help.update', title: '새 판 확인', menu: '도움말', run: () => checkUpdate(false) });
  addCmd({ id: 'link.watch', title: 'NAIS3 저장 폴더 지켜보기 (켜기·끄기)', menu: 'AI', group: 'link', words: '연동 nais 폴더 자동 가져오기', checked: () => linkState().on, run: () => (linkState().on ? stopWatch() : startWatch(!linkState().name)) });
  addCmd({ id: 'link.send', title: '지금 그림을 NAIS3로 보내기 (폴더에 저장)', menu: 'AI', group: 'link', keys: 'Ctrl+Shift+E', words: '연동 nais 내보내기', enabled: () => !!canvasOf(), run: () => sendOut(!linkState().out) });
  addCmd({ id: 'tool.swatches', title: '색 견본…', menu: '도구', group: 'color', words: '팔레트 색상 스포이드 palette', run: swatchDialog });
  addCmd({ id: 'help.usage', title: 'API 사용 기록', menu: '도움말', run: usageDialog });
  addCmd({ id: 'help.keys', title: '단축키 보기·바꾸기', menu: '도움말', run: () => settingsDialog('keys') });
  setMenuItem(id => cmdItem(cmd(id)));
}

// ---------- 뼈대 ----------
function build() {
  const app = h('div.app');
  els.menubar = h('nav.menubar', { 'aria-label': '메뉴' });
  els.name = h('input.proj-name', { type: 'text', 'aria-label': '작업 이름', spellcheck: 'false', onchange: e => { state.project.name = e.target.value.trim() || '새 작업'; commit('작업 이름 바꾸기'); } });
  els.switch = h('div.room-switch', { role: 'tablist', 'aria-label': '가운데 화면' });
  // 작업 바꾸기: 이름 옆 단추로 최근 작업을 바로 (8.x의 작업 탭처럼 두 번 누르면 바뀌어요)
  const pb = h('button.icon-btn.proj-btn', { title: `다른 작업으로 바꾸기 (최근 작업, ${fmtKeys(keysOf('file.nextProject'))})`, 'aria-label': '최근 작업', 'aria-haspopup': 'menu', onclick: async () => { await loadRecent(); const r = pb.getBoundingClientRect(), it = recentItems(9); showMenu([...(it.length ? it : [{ head: '최근 작업' }, { label: '아직 다른 작업이 없어요', disabled: true, run: () => {} }]), '-', cmdItem(cmd('file.new')), cmdItem(cmd('file.projects'))], r.left, r.bottom + 2, pb); } }, icon('chevron', 12));
  const top = h('header.top', null,
    h('div.brand', { title: '감자 편집기 ' + VERSION }, h('span.brand-mark', { 'aria-hidden': 'true' }), h('span.brand-name', null, '감자 편집기')),
    els.menubar, els.name, pb, els.switch, h('span.grow'),
    h('button.top-btn', { title: '명령 찾기 (Ctrl + K)', onclick: () => run('view.palette') }, icon('search'), h('span', null, '명령 찾기'), h('kbd', null, 'Ctrl K')),
    els.mode = h('button.icon-btn', { onclick: () => settings.set('layoutMode', settings.get('layoutMode') === 'rooms' ? 'single' : 'rooms') }),
    h('button.icon-btn', { title: '설정 (Ctrl + ,)', 'aria-label': '설정', onclick: () => run('app.settings') }, icon('gear')));
  els.rail = h('nav.rail', { 'aria-label': '작업실' });
  els.work = h('div.work');
  els.center = h('main.center');
  els.status = h('footer.status');
  app.append(top, h('div.body', null, els.rail, els.work), els.status);
  document.body.append(app);

  MENUS.forEach(name => {
    const b = h('button.mb-item', { 'aria-haspopup': 'menu', onclick: () => openMenu(b, name), onpointerenter: () => { if (document.querySelector('.mb-item.on') && !b.classList.contains('on')) openMenu(b, name); } }, name);
    els.menubar.append(b);
  });
}
function openMenu(b, name) {
  const items = []; let g;
  cmds().filter(c => c.menu === name).forEach(c => { if (items.length && c.group !== g) items.push('-'); g = c.group; items.push(cmdItem(c)); if (c.id === 'file.projects') items.push(...recentItems(5)); });
  const r = b.getBoundingClientRect();
  showMenu(items, r.left, r.bottom + 2, b);
  b.classList.add('on');
}

function mountRoom() {
  if (live && live.destroy) live.destroy();
  const r = roomOf();
  els.center.replaceChildren(); els.center.dataset.room = r.id;
  live = r.mount(els.center) || {};
  renderDock(els.work, els.center);
}

function renderChrome() {
  const single = settings.get('layoutMode') === 'single', cur = settings.get('room');
  document.body.dataset.mode = settings.get('layoutMode');
  document.body.toggleAttribute('data-nostatus', settings.get('statusBar') === false);
  const tab = cls => r => h('button.' + cls + (r.id === cur ? '.on' : ''), { role: 'tab', 'aria-selected': String(r.id === cur), title: `${r.title} 작업실 (${fmtKeys(keysOf('room.' + r.id))})`, onclick: () => settings.set('room', r.id) }, icon(r.icon, cls === 'rail-item' ? 20 : 15), h('span', null, r.title));
  els.rail.replaceChildren(...ROOMS.map(tab('rail-item')));
  els.switch.replaceChildren(...ROOMS.map(tab('switch-item')));
  els.mode.replaceChildren(icon(single ? 'single' : 'panels'));
  els.mode.title = single ? '지금: 한 화면에 모두. 눌러서 작업실 나누기로' : '지금: 작업실 나누기. 눌러서 한 화면에 모두로';
  els.mode.setAttribute('aria-label', '화면 방식 바꾸기');
}

function renderStatus() {
  const r = roomOf();
  const parts = (r.status ? r.status() : []).map(t => h('span.st-cell', null, t));
  const zoom = r.zoomText && r.zoomText();
  els.status.replaceChildren(...[
    settings.get('hints') ? h('span.st-hint', null, r.hint ? r.hint() : '') : h('span.grow'),
    ...parts,
    zoom && h('button.st-cell.st-btn', { title: '화면에 맞추기', onclick: () => (r.fit ? r.fit() : run('view.fit')) }, zoom),
    jobChip(),   // 도는 AI 일 (어느 작업실에서든)
    h('span.st-cell' + (state.saved ? '' : '.dirty'), null, state.saved ? '저장됨' : state.saveErr ? '저장 못 함' : '저장하는 중'),
    h('button.st-cell.st-btn', { title: '2.0에서 달라지는 것', onclick: () => run('help.plan') }, VERSION),
  ].filter(Boolean));
}

function refresh() {
  if (document.activeElement !== els.name) els.name.value = state.project.name;
  document.title = state.project.name + ' - 감자 편집기';
  if (live && live.update) live.update();
  updatePanels(); renderStatus();
}

// ---------- 창들 ----------
// 밝기: 어둡게 / 밝게 / 컴퓨터 설정 따르기
function applyTheme() { const t = settings.get('theme'); document.documentElement.dataset.theme = t === 'light' || (t === 'system' && matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark'; }
// 사용법: 처음 쓰는 사람이 어디서 무엇을 하는지 한눈에 보게
function helpDialog() {
  const sec = (t, rows) => [h('h3', null, t), h('table.plan', null, h('tbody', null, rows.map(([a, b]) => h('tr', null, h('th', { scope: 'row' }, a), h('td', null, b)))))];
  dialog({ title: '사용법', wide: true, buttons: [{ label: '단축키 보기', run: () => { settingsDialog('keys'); } }, { label: '닫기', primary: true }], body: h('div.help', null,
    ...sec('시작하기', [['그림 넣기', '그림이나 폴더를 창에 끌어다 놓거나, 파일 메뉴의 그림 열기·폴더째 넣기를 써요. 넣은 그림은 왼쪽 보관함에 이름의 숫자 차례(1, 2, 10)로 모여요.'], ['작업실', '위쪽 단추나 Alt+1~5로 이미지, 컷, 영상, 캐릭터, 일괄 처리를 오가요.'], ['명령 찾기', 'Ctrl+K를 누르고 하고 싶은 일을 적으면 어느 메뉴에 있든 바로 찾아요.'], ['저장', '작업은 저절로 저장돼요. 파일로 따로 남기거나 다른 컴퓨터로 옮기려면 파일 메뉴의 이 작업 백업을 써요.']]),
    ...sec('작업', [['새 작업', 'Ctrl+Alt+N. 이름, 시작할 작업실, 컷이면 페이지 크기(웹툰, 만화, A4, 정사각, 직접)를 한 번에 정해요. 그 창에 그림·폴더·ZIP을 끌어 놓으면 바로 시작해요. 지금 작업이 비어 있으면 새로 만들지 않고 그 자리를 써요.'], ['작업 바꾸기', '작업 이름 옆 단추나 파일 메뉴의 최근 작업에서 골라요. 설치판은 Ctrl+Tab으로 바로 전 작업으로 가요(Ctrl을 누른 채 Tab을 더 누르면 더 앞의 작업). 최근에 오간 작업 셋은 되돌리기 기록이 이어져요. 지금 작업을 저장하지 못하는 때(저장 공간이 꽉 참 등)에는 내용을 잃지 않게 바꾸지 않아요.'], ['작업 목록', 'Ctrl+Shift+O. 미리보기, 담긴 것(그림·페이지·장면), 고친 때, 크기를 보고 이름 바꾸기·복제·백업·지우기를 해요. 복제는 번역판·수정판을 만들 때 써요(그림 파일은 함께 써요).'], ['백업', '파일 메뉴의 이 작업 백업·모든 작업 백업으로 ZIP 하나에 그림까지 담아요. 백업 들여오기에서 같은 작업이 이미 있으면 사본으로, 덮어쓰기, 건너뛰기 중에 골라요. 아주 큰 백업(4GB 넘게)도 돼요.'], ['파일 끌어 놓기', 'NovelAI·NAIS3가 묶어 준 ZIP을 창이나 보관함에 놓으면 풀어서 ZIP 이름 폴더로 넣어요. 윈도우·알집·반디집으로 묶은 ZIP의 한글 폴더 이름도 그대로예요. 백업 ZIP은 들여오고, 8.x 작업 파일(.json)은 새 작업으로 가져와요.']]),
    ...sec('보기', [['자리 접기', '보기 메뉴의 왼쪽·오른쪽·아래 자리 접기, 또는 경계를 두 번 눌러요. 탭 이름만 가장자리에 남고, 누르면 그 패널로 펼쳐져요. 작업실마다 따로 기억해요.'], ['그림만 크게', 'Ctrl+\\로 패널을 모두 숨기고, 한 번 더 누르면 돌아와요. 전체 화면(F11)과 함께 쓰면 그림 칸이 가장 넓어요. 아래 상태 줄도 보기 메뉴에서 끌 수 있어요.']]),
    ...sec('보관함', [['놓기', '두 번 누르거나 Enter를 누르면 지금 작업실에 놓여요. 이미지 작업실은 레이어로, 컷 작업실은 컷으로(고른 컷이 있으면 그 컷에), 영상 작업실은 맨 끝 장면으로 들어가요. 우클릭 메뉴도 작업실에 맞게 바뀌어요.'], ['여러 장 고르기', 'Ctrl이나 Shift를 누르고 누르면 여러 장이 골라지고, 고른 차례대로 번호가 붙어요. 세로로 자동 배치와 장면 넣기가 이 번호 차례를 따라요. Esc나 아래쪽 풀기로 풀어요.'], ['키', '보관함을 누른 뒤에는 화살표로 옮겨 다니고, Delete는 보관함 그림만 빼요(Shift·Ctrl과 함께 눌러도 레이어·컷·장면은 그대로). F2 이름 바꾸기, Ctrl+A 모두 고르기.'], ['표시', '사용 중은 그림판·컷·장면에서 쓰는 그림, 투명은 배경이 투명한 그림이에요. 쓰는 그림을 빼면 보관함에서만 뺄지, 쓰는 곳에서도 지울지 물어요.'], ['차례와 정리', '위쪽 차례 단추로 이름 차례·넣은 차례·큰 그림부터 바꿔요. 보관함에서 뺀 그림의 파일은 되돌리기가 끝난 뒤(다음에 켤 때) 저장 공간에서 지워져요.']]),
    ...sec('이미지 작업실', [['고르기', '네모·동그라미·올가미·마법봉·마법 붓·AI로 고르기. Shift는 더하기, Alt는 빼기예요.'], ['고른 곳에 하는 일', '고르기 메뉴에서 새 레이어로, 지우기, 흐리게, 모자이크, 색 채우기, 그림판 자르기, 가림막.'], ['보정', '레이어를 고르면 오른쪽 속성에 밝기·대비·곡선이 나와요. 아무것도 안 고르면 전체 보정이에요.'], ['AI', 'AI 메뉴에 배경 지우기, 화질 키우기, AI로 지우기, 자동 흰칠, NovelAI, 제미나이가 있어요.']]),
    ...sec('컷 작업실', [['그림 놓기', '보관함 그림을 페이지 아무 데나 끌어다 놓으면 그림 비율대로 컷이 생기고, 컷 위에 놓으면 그 컷에 담겨요. 보관함에서 두 번 눌러도, 컴퓨터의 그림 파일을 끌어 놓거나 붙여넣어도 돼요. 컷을 두 번 누르면 컷 안의 그림을 옮겨요.'], ['웹툰', '세로로 자동 배치로 그림을 아래로 쌓고, 아래로 늘리기·내용 끝에 맞춰 줄이기로 길이를 맞춰요. 휠은 위아래로 넘기고 Ctrl+휠이 확대예요. 내보내기에서 세로로 잘라 여러 장으로 저장해요.'], ['효과음', '왼쪽 효과음 탭에서 찾아 누르거나 끌어 놓아요. 놓은 뒤 색 입히기·테두리·뒤집기를 바꿔요.'], ['손잡이', '모서리·변을 끌어 크기를, 위쪽 동그라미를 끌어 돌려요(Shift는 15도씩). Ctrl+A 모두 고르기, Ctrl+D 복제, Ctrl+[ ] 순서, 빈 곳을 끌면 여러 개를 골라요.'], ['글자 꾸밈', '글자를 고르면 오른쪽에 글자 모양 견본 16가지가 보여요. 이중 테두리, 흔들림, 휘기, 입체, 후광, 그림자, 배경 띠를 따로 맞출 수 있어요. 위쪽 줄의 효과음에서 효과음 글자를 바로 넣어요.'], ['컷 분위기', '컷을 고르면 밤·회상·몽환·긴장·공포·흑백 톤·노을·속도감을 고를 수 있어요. 보정, 스크린톤, 컷 안 효과선도 직접 맞추고, 다른 컷에 복사해 붙여요.'], ['컷 더 다루기', '컷 나누기에서 직선·곡선으로 자르고, 12가지 모양으로 나눠요. 보관함 그림을 Shift를 누른 채 컷에 놓으면 그 컷에 겹쳐져요(열 장까지). 도형·틀에서 도형, 색 화면, 카메라 틀(뷰파인더·REC·영화 띠·비디오테이프·필름)을 넣어요.'], ['펜', '펜 도구(P)로 페이지 위에 그려요. 이어 그으면 한 그림에 모여요.'], ['내 모양', '말풍선이나 글자의 지금 모양을 저장하면 미리보기가 생겨요. 별표를 켜면 새로 넣을 때 그 모양으로 들어가요.'], ['가리기', '가리기 도구(X)를 고르면 오른쪽에서 네모·타원·붓으로 칠하기와 모자이크·흐리게·흰칠, 부드럽게를 정해요. 위쪽 줄의 자동 흰칠은 이 페이지의 컷들에서 가릴 곳을 찾아 가려요.'], ['요소 목록', '아무것도 고르지 않으면 오른쪽에 요소 목록이 보여요. 눌러서 고르고, 숨기고, 잠가요.'], ['도구', 'V 고르기, C 컷, K 선으로 자르기, X 가리기, B 말풍선, T 글자, L 집중선. Shift를 누르고 누르면 여러 개를 함께 골라요. 화살표로 1칸씩, Shift와 함께면 10칸씩 옮겨요.'], ['말풍선', '오른쪽의 종류 견본을 고르고 끌거나 눌러서 놓아요. 두 번 누르거나 Enter를 누르면 그 자리에서 대사를 고쳐요. 꼬리 끝의 노란 점을 끌어 방향을 바꾸고, 말풍선 여럿을 함께 골라 이어 붙일 수 있어요. 모양·선(펜, 붓, 스케치, 점선)·겹줄·번짐·손맛을 따로 바꿀 수 있어요.'], ['대사', '컷 메뉴에서 번역, 다듬기, 대사 초안, 그림 속 글자 번역을 해요.']]),
    ...sec('영상 작업실', [['장면', '보관함 그림을 두 번 누르거나 아래 줄로 끌어 장면으로 넣어요. 탐색기의 그림·영상·소리 파일을 끌어 놓아도 돼요. 장면마다 길이, 겹쳐 바뀜, 화면 움직임을 정해요.'], ['자막·소리·얹는 그림', '오른쪽 칸에서 넣어요. 움직임 점으로 시간에 따라 바뀌게 할 수 있어요.'], ['내보내기', 'Ctrl+M. MP4, GIF, WebP로 저장해요.']]),
    ...sec('캐릭터 작업실', [['차례', '① 뼈대 맞추기 → ② 부위 나누기 → ③ 움직임 만들기. 다 되면 영상 작업실로 보내거나 파일로 내보내요.']]),
    ...sec('일괄 처리 작업실', [['대상', '보관함 전체, 폴더 하나, 보관함에서 고른 그림(고른 차례대로) 가운데 골라요. 보관함의 그림이나 폴더를 우클릭해 \'일괄 처리…\'를 눌러도 돼요.'],
      ['할 일', '지금 그림판에서 한 일 따라 하기, 자동 흰칠, 배경 지우기, 화질 키우기, 크기(긴 쪽·폭·높이·배율). 웹툰 올리는 곳의 폭 690, 720, 800에 맞출 수 있어요.'],
      ['저장', '형식(PNG·JPG·WebP)과 화질, NAI 정보 지우기·남기기, 이름 규칙({폴더}_{번호:03} 같은 것)을 골라요. 결과는 파일(ZIP이나 폴더)로 저장하거나 보관함의 새 폴더에 원래 폴더 모양 그대로 넣어요. 보관함에 넣은 것은 되돌리기로 뺄 수 있어요.'],
      ['NAI 정보', '지우기를 고르면 글자 칸뿐 아니라 투명도에 숨은 정보까지 지워서, 올려도 프롬프트가 남지 않아요. 남기기는 PNG로 저장할 때 글자 칸까지 남아요.'],
      ['자동 흰칠 확인', '\'저장하기 전에 한 장씩 확인하기\'를 켜면 모두 찾은 뒤 확인 창이 떠요. 왼쪽에서 그림을 고르고 붓으로 더 칠하거나(B) 지워요(E). 굵기는 [ ]나 휠, ←/→로 넘기고, Ctrl+Z로 되돌려요. 못 찾은 그림은 따로 표시돼요.'],
      ['내 방법', '설정을 이름 붙여 저장해 두고 위쪽 \'내 방법\'에서 골라 다시 써요. 따라 하기를 켠 방법은 그 그림판도 함께 담아 두어서, 그림판을 지우거나 다른 작업에서도 그대로 따라 해요. \'열어 보기\'로 그 그림판을 다시 고칠 수 있어요. 방법은 이 컴퓨터에 남고, 작업 백업에는 들어가지 않아요.'],
      ['시작과 멈추기', 'Ctrl+Enter나 아래 단추로 시작해요. 도는 동안 단추가 \'멈추기\'로 바뀌고, 멈추면 처리한 것만 저장할지 물어봐요.']])) });
}
// 오류 기록: 생긴 오류와 거절을 모아 보고, 파일로 저장하거나 복사해요
function errDialog() {
  const L = errLog();
  const d = dialog({ title: '오류 기록', wide: true, buttons: [{ label: '기록 지우기', run: () => { errClear(); } }, { label: '복사', run: () => { navigator.clipboard.writeText(errText()).then(() => toast('오류 기록을 복사했어요.'), () => toast('복사하지 못했어요. 파일로 저장해 주세요.')); return false; } }, { label: '파일로 저장', primary: true, run: () => { download(new Blob([errText()], { type: 'text/plain' }), `감자편집기2 오류 기록 ${new Date().toISOString().slice(0, 10)}.txt`); return false; } }],
    body: L.length ? h('div.vid-form', null, h('p.dlg-text', null, `오류와 거절 ${L.length}건이 남아 있어요. 파일로 저장하거나 복사해서 보내 주시면 원인을 찾기 쉬워요. API 키나 토큰은 기록하지 않아요.`),
      h('div.err-list', null, L.slice(0, 200).map(r => h('div.err-row', null, h('span.plan-when', null, new Date(r.t).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'medium' }) + (r.where ? ' · ' + r.where : '')), h('b', null, r.msg), r.detail ? h('code', null, r.detail) : null))))
      : h('p.dlg-text', null, '기록된 오류가 없어요.') });
}
// 색 견본: 자주 쓰는 색을 모아 두면 모든 색 고르는 창에 견본으로 나와요
function swatchList() {
  let dl = document.getElementById('swatches'); if (!dl) { dl = h('datalist', { id: 'swatches' }); document.body.append(dl); new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.querySelectorAll) (n.matches('input[type=color]') ? [n] : n.querySelectorAll('input[type=color]')).forEach(i => i.setAttribute('list', 'swatches')); }).observe(document.body, { childList: true, subtree: true }); }
  dl.replaceChildren(...(settings.get('swatches') || []).map(c => h('option', { value: c })));
}
function swatchDialog() {
  const box = h('div.sw-list'), get = () => settings.get('swatches') || [], set = v => { settings.set('swatches', v.slice(0, 48)); swatchList(); draw(); };
  const pick = h('input', { type: 'color', value: '#d3a94e', 'aria-label': '넣을 색' });
  const draw = () => box.replaceChildren(...get().map(c => h('button.sw', { style: `background:${c}`, title: `${c} (누르면 지워요)`, 'aria-label': `${c} 지우기`, onclick: () => set(get().filter(x => x !== c)) })), !get().length && h('p.empty', null, '아직 모아 둔 색이 없어요.'));
  draw();
  dialog({ title: '색 견본', body: h('div.vid-form', null, box,
    h('div.btn-row', null, pick, h('button.btn.small', { onclick: () => set([...new Set([...get(), pick.value.toLowerCase()])]) }, '이 색 넣기'),
      window.EyeDropper && h('button.btn.small', { title: '화면 아무 곳이나 눌러 그 색을 넣어요', onclick: async () => { try { const r = await new window.EyeDropper().open(); set([...new Set([...get(), r.sRGBHex.toLowerCase()])]); } catch (_) { /* 그만둠 */ } } }, '화면에서 색 뽑기')),
    h('p.dlg-text', null, '여기 모은 색은 말풍선, 글자, 바탕색처럼 색을 고르는 모든 곳에 견본으로 나와요. 다른 작업에서도 같이 써요.')), buttons: [{ label: '닫기', primary: true }] });
}
// ---------- 작업 ----------
// 때: 오늘 14:20 / 어제 14:20 / 3월 2일 14:20 (8.x와 같아요)
const when = t => { const d = new Date(t), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1); const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; return d.toDateString() === now.toDateString() ? `오늘 ${hm}` : d.toDateString() === y.toDateString() ? `어제 ${hm}` : `${d.getFullYear() !== now.getFullYear() ? d.getFullYear() + '년 ' : ''}${d.getMonth() + 1}월 ${d.getDate()}일 ${hm}`; };
const mbText = n => n < 1048576 ? '1MB 미만' : n < 1073741824 ? Math.round(n / 1048576) + 'MB' : (n / 1073741824).toFixed(1) + 'GB';
const whatIn = p => [p.media && `그림 ${p.media}장`, p.pages && `페이지 ${p.pages}쪽`, p.scenes && `장면 ${p.scenes}개`, p.canvases && `그림판 ${p.canvases}개`].filter(Boolean).join(' · ') || '빈 작업';
const uniqName = (base, names) => { const S = new Set(names); if (!S.has(base)) return base; let n = 2; while (S.has(`${base} ${n}`)) n++; return `${base} ${n}`; };
const plain = n => /^새 작업( \d+)?$/.test(n || '');
const eul = n => { const c = String(n).trim().slice(-1).charCodeAt(0); return c >= 0xac00 && c <= 0xd7a3 ? ((c - 0xac00) % 28 ? '을' : '를') : '을(를)'; };   // 이름 뒤 을/를
// 작업마다 마지막에 쓰던 작업실: 작업을 바꾸면 그 작업실로 열어요 (컷 작업은 컷 작업실로)
const ROOMS_KEY = 'potato2.rooms', roomMap = () => { try { return JSON.parse(localStorage.getItem(ROOMS_KEY) || '{}'); } catch (_) { return {}; } };
const keepRoom = () => { try { const m = roomMap(); m[state.project.id] = settings.get('room'); const ks = Object.keys(m); if (ks.length > 60) delete m[ks[0]]; localStorage.setItem(ROOMS_KEY, JSON.stringify(m)); } catch (_) { /* 기억만 못 해요 */ } };
// 최근에 연 차례 (지금 작업이 맨 앞). 손대지 않은 빈 작업은 떠나면 지워지니 넣지 않아요
async function mru() {
  const all = await listProjects(), order = recentIds(), rank = p => { const i = order.indexOf(p.id); return i < 0 ? order.length + all.indexOf(p) : i; };
  return all.filter(p => !(p.id === state.project.id && isBlank() && plain(state.project.name))).sort((a, b) => (b.id === state.project.id) - (a.id === state.project.id) || rank(a) - rank(b));
}
let recent = [];
let lrN = 0;
async function loadRecent() { const n = ++lrN; try { const r = await mru(); if (n === lrN) recent = r; } catch (_) { /* 목록만 못 읽어요 */ } return recent; }   // 늦게 온 옛 결과로 덮지 않게
const recentItems = n => { const r = recent.filter(p => p.id !== state.project.id).slice(0, n); return r.length ? [{ head: '최근 작업' }, ...r.map(p => ({ label: p.name, keys: when(p.at), run: () => switchTo(p.id) }))] : []; };
// 작업 목록의 미리보기: 지금 작업실에 맞게 첫 페이지·그림판·첫 장면·첫 그림을 작게 그려 둬요 (blobs의 'pt:작업 id')
let thumbKey = '';
async function thumbNow() {
  const p = state.project, k = p.id + ':' + p.at + ':' + settings.get('room'); if (isBlank(p) || (k === thumbKey && state.saved)) return;   // 저장한 뒤 바뀐 게 없으면 그대로
  thumbKey = k;
  try {
    const W = 160, H = 120, c = h('canvas', { width: W, height: H }), g = c.getContext('2d'), room = settings.get('room');
    g.fillStyle = '#26282d'; g.fillRect(0, 0, W, H);
    const fitTo = (w, hh, top, x0 = 0, y0 = 0) => { const k = Math.max(W / w, H / hh); g.translate((W - w * k) / 2 - x0 * k, (top && hh * k > H * 1.4 ? 0 : (H - hh * k) / 2) - y0 * k); g.scale(k, k); };
    const small = async id => { const b = await idb.get('blobs', 't:' + id) || await idb.get('blobs', id); if (!b) return false; const bm = await createImageBitmap(b); fitTo(bm.width, bm.height); g.drawImage(bm, 0, 0); bm.close(); return true; };
    const pg = (p.pages || []).find(x => x.id === p.activePage) || (p.pages || []).find(x => x.els.length), cv = canvasOf() || p.canvases.find(x => x.layers.length), sc = (p.sequences || []).flatMap(q => q.scenes || []).find(x => x.mediaId);
    const page = async () => { if (!pg || !pg.els.length) return false; const ids = new Set(p.media.map(m => m.id)), want = [...JSON.stringify(pg).matchAll(/"(m[0-9a-z]{9,13})"/g)].map(x => x[1]).filter(id => ids.has(id)); await Promise.all([...new Set(want)].slice(0, 60).map(ensureBitmap));
      // 요소가 놓인 곳을 둘러싼 네모를 채워요 (웹툰처럼 긴 페이지는 내용의 맨 위부터)
      const vis = pg.els.filter(e => !e.hide), m = pg.w * 0.03, x0 = Math.max(0, Math.min(...vis.map(e => e.x)) - m), y0 = Math.max(0, Math.min(...vis.map(e => e.y)) - m), x1 = Math.min(pg.w, Math.max(...vis.map(e => e.x + e.w)) + m), y1 = Math.min(pg.h, Math.max(...vis.map(e => e.y + e.h)) + m);
      if (vis.length && x1 > x0 && y1 > y0) fitTo(x1 - x0, y1 - y0, true, x0, y0); else fitTo(pg.w, pg.h, true); renderPage(g, pg); return true; };
    const canvas = async () => { if (!cv || !cv.layers.length) return false; const t = await flatten(cv); fitTo(t.width, t.height); g.drawImage(t, 0, 0); return true; };
    const scene = async () => !!sc && small(sc.mediaId);
    const order = room === 'cut' ? [page, canvas, scene] : room === 'video' ? [scene, canvas, page] : [canvas, page, scene];
    let ok = false; for (const f of order) if ((ok = await f())) break;
    if (!ok) { const m = p.media.find(m => !m.hidden); if (!m || !await small(m.id)) return; }
    const b = await new Promise(r => c.toBlob(r, 'image/webp', 0.8)); if (b) await idb.put('blobs', 'pt:' + p.id, b);
  } catch (_) { /* 미리보기만 못 만들어요 */ }
}
// 작업 바꾸기: 미리보기를 남기고, 저장하고, 연 다음 되돌리기 기록도 이어 가요 (store가 최근 작업 셋의 기록을 들고 있어요). 한 번에 하나씩
let swq = Promise.resolve(true), goingTo = null;   // goingTo: 줄 서서 열리기를 기다리는 마지막 작업 (빨리 여러 번 바꿔도 차례가 엉키지 않게)
function switchTo(id) {
  if (held()) { toast('지금 하는 일(AI 작업, 내보내기 등)이 끝난 뒤에 다른 작업으로 바꿀 수 있어요.', 'err'); return Promise.resolve(false); }   // 끝난 결과가 엉뚱한 작업에 들어가지 않게
  goingTo = id; if (!cyc) front([id]);
  return (swq = swq.catch(() => {}).then(async () => {
    try {
      if (id === state.project.id) return true;
      await thumbNow(); keepRoom();
      let why = ''; const ok = await openProject(id).catch(e => { why = (e && e.message) || ''; return false; });   // 지금 작업을 저장하지 못하면 바꾸지 않아요
      if (!ok) toast(why || '그 작업을 열지 못했어요. 작업 목록에서 다시 골라 보세요.', 'err');
      const r = ok && roomMap()[id]; if (r && r !== settings.get('room') && ROOMS.some(x => x.id === r)) settings.set('room', r);
      loadRecent(); return ok;
    } finally { if (goingTo === id) goingTo = null; }
  }));
}
// Ctrl+Tab: 바로 전 작업으로. Ctrl을 누른 채 Tab을 더 누르면 처음 누를 때의 최근 차례를 따라 더 앞의 작업으로 (Shift는 거꾸로).
// 윈도우의 Alt+Tab처럼 거쳐 간 작업은 최근 차례를 바꾸지 않아요: 손을 떼면 도착한 작업만 맨 앞으로
let cyc = null, cycT = 0;
const front = ids => { const r = new Map(ids.map((id, i) => [id, i])); recent = [...recent].sort((a, b) => (r.has(a.id) ? r.get(a.id) : 1e6) - (r.has(b.id) ? r.get(b.id) : 1e6)); };   // 목록을 다시 읽기 전에 차례만 먼저
const endCycle = () => { const c = cyc; cyc = null; if (!c || c.at < 0) return; const order = [c.ids[c.at], ...c.ids.filter((_, i) => i !== c.at)]; front(order); swq.then(() => { setRecentOrder(order); loadRecent(); }); };
async function cycle(d) {
  clearTimeout(cycT); cycT = setTimeout(endCycle, 2500);
  if (!cyc && !recent.length) await loadRecent();
  if (!cyc) { const ids = recent.map(p => p.id); cyc = { ids, at: ids.indexOf(goingTo || state.project.id) }; }   // 누르는 순간의 차례를 바로 잡아요 (Ctrl을 일찍 떼도 엉키지 않게)
  const n = cyc.ids.length; if (!n || (n === 1 && cyc.at === 0)) { toast('바꿀 다른 작업이 없어요. 파일 메뉴의 새 작업으로 만들 수 있어요.'); return; }
  const was = cyc.at; cyc.at = cyc.at < 0 && d < 0 ? n - 1 : ((cyc.at + d) % n + n) % n;
  if (await switchTo(cyc.ids[cyc.at])) toast(`'${state.project.name}' 작업을 열었어요.`);
  else if (cyc) cyc.at = was;   // 못 바꿨으면(저장 못 함, 하는 일이 도는 중) 다음 Ctrl+Tab이 같은 작업부터 다시 해요
}
addEventListener('keyup', e => { if (e.key === 'Control' || e.key === 'Meta') { clearTimeout(cycT); endCycle(); } });

async function projectsDialog() {
  await thumbNow();
  const list = h('div.proj-list'), find = h('input.text', { type: 'search', placeholder: '작업 이름으로 찾기', 'aria-label': '작업 찾기', oninput: () => draw() }), use = h('p.set-note.proj-use'), urls = [];
  const d = dialog({ title: '작업 목록', wide: true, onClose: () => urls.forEach(u => URL.revokeObjectURL(u)), body: h('div.vid-form', null, find, list, use,
    h('div.btn-row', null, h('button.btn.small', { onclick: () => backup([state.project.id]), title: '지금 작업과 그 안의 그림을 ZIP 파일 하나로 저장해요. 다른 컴퓨터로 옮기거나 따로 남겨 둘 때 써요.' }, '이 작업 백업'), h('button.btn.small', { onclick: () => backup(null), title: '모든 작업을 ZIP 파일 하나로 저장해요. 그림이 많으면 파일이 커요.' }, '모든 작업 백업'),
      h('button.btn.small', { onclick: () => pickJobs('.zip,application/zip', { stay: true, after: draw }), title: '백업 ZIP을 작업 목록에 들여와요. 같은 작업이 이미 있으면 사본으로 넣을지, 덮어쓸지 물어요.' }, '백업 들여오기…'),
      h('button.btn.small', { onclick: () => pickJobs('.json,application/json', { after: () => d.close() }), title: '8.x의 "작업 파일 저장"으로 만든 .json을 새 작업으로 가져와요. 여러 개를 한 번에 골라도 돼요.' }, '8.x 파일 가져오기…'))),
    buttons: [{ label: '닫기' }, { label: '새 작업…', primary: true, run: () => { newDialog(); } }] });
  const row = p => {
    const now = p.id === state.project.id, img = h('span.proj-thumb', { 'aria-hidden': 'true' });
    idb.get('blobs', 'pt:' + p.id).then(b => { if (b) { const u = URL.createObjectURL(b); urls.push(u); img.append(h('img', { src: u, alt: '' })); } }).catch(() => {});
    return h('div.proj' + (now ? '.on' : ''), { 'data-proj': p.id },
      h('button.proj-open', { title: now ? '지금 열려 있는 작업이에요' : '이 작업 열기', onclick: async () => { if (now) return; d.close(); await switchTo(p.id); } },
        img, h('span.proj-info', null, h('b', null, p.name), h('span', null, whatIn(p))), h('span.proj-when', null, when(p.at)), h('span.proj-size', { title: '이 작업의 그림 파일 크기 (복제한 작업과는 함께 써요)' }, p.bytes ? mbText(p.bytes) : '')),
      now ? h('span.proj-now', null, '지금 작업') : null,
      h('button.btn.small', { title: '작업 이름 바꾸기', onclick: async () => { const n = await askText('작업 이름 바꾸기', p.name, '바꾸기'); if (n && n !== p.name && await renameProject(p.id, n)) { draw(); loadRecent(); } } }, '이름 바꾸기'),
      h('button.btn.small', { title: '번역판·수정판처럼 이 작업을 하나 더 만들어요. 그림 파일은 함께 써서 저장 공간을 더 쓰지 않아요.', onclick: async () => { const q = await copyProject(p.id, uniqName(p.name + ' 사본', (await listProjects()).map(x => x.name))); if (!q) return; idb.get('blobs', 'pt:' + p.id).then(b => b && idb.put('blobs', 'pt:' + q.id, b)).catch(() => {}); toast(`'${q.name}'${eul(q.name)} 만들었어요. 눌러서 열어요.`); draw(); loadRecent(); } }, '복제'),
      h('button.btn.small', { title: '이 작업만 백업 파일(ZIP)로 저장해요', onclick: () => backup([p.id], p.name) }, '백업'),
      now ? h('span.proj-gap') : h('button.icon-btn', { title: '이 작업 지우기', 'aria-label': `${p.name} 지우기`, onclick: async () => { if (await confirmBox('작업 지우기', `'${p.name}' 작업과 그 안의 그림을 모두 지워요. 되돌릴 수 없어요. 남겨 두려면 먼저 백업하세요.`, '지우기', true)) { await deleteProject(p.id); draw(); loadRecent(); } } }, icon('trash')));
  };
  const draw = async () => {
    const q = find.value.trim().toLowerCase(), all = await mru(), ps = q ? all.filter(p => p.name.toLowerCase().includes(q)) : all;
    list.replaceChildren(...ps.map(row));
    if (!ps.length) list.append(h('p.empty', null, all.length ? '그 이름의 작업이 없어요.' : '저장된 작업이 아직 없어요. 그림을 넣거나 고치면 저절로 저장돼요.'));
    if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(u => { if (u && u.usage != null) use.textContent = `작업 ${all.length}개 · 이 컴퓨터의 저장 공간 ${mbText(u.usage)} 쓰는 중${u.quota ? `, 남은 공간 약 ${mbText(Math.max(0, u.quota - u.usage))}` : ''}. 안 쓰는 그림은 파일 메뉴의 '안 쓰는 그림 정리'로 비워요.`; }).catch(() => {});
  };
  draw();
}
// 백업: ids가 없으면 모든 작업
async function backup(ids, name) {
  const b = busy('백업 파일을 만드는 중이에요.');
  try {
    const { backupZip } = await import('./core/backup.js'), r = await backupZip(ids, (a, n, k) => b.set(k === 'zip' ? `파일을 묶는 중이에요. ${a} / ${n}` : `백업 파일을 만드는 중이에요. 작업 ${a} / ${n}`));
    b.set('저장하는 중이에요.');
    const ok = await download(r.blob, `감자편집기2 백업 ${new Date().toISOString().slice(0, 10)}${ids ? ' ' + (name || state.project.name || '') : ''}.zip`);
    b.done(ok ? `작업 ${r.count}개를 백업 파일(${mbText(r.blob.size)})로 저장했어요. 백업 들여오기로 언제든 되살려요.` : '');
  } catch (e) { b.done('백업하지 못했어요. ' + (e.message || ''), 'err'); }
}
// 파일 고르기 → 작업 파일 열기 (백업 ZIP, 8.x 작업 파일)
function pickJobs(accept, o = {}) {
  const i = h('input', { type: 'file', accept, multiple: true });
  i.onchange = async () => { const fs = [...i.files]; if (!fs.length) return; await openJobs(fs, o); if (o.after) o.after(); };
  i.click();
}
// 작업 파일 열기: 어디서 왔든(메뉴, 작업 목록, 새 작업 창, 창이나 보관함에 끌어 놓기) 이 길로 와요
async function openJobs(files, o = {}) {
  const pk = async f => isZip(f) || (await f.slice(0, 4).text().catch(() => '')) === 'PK\x03\x04', zips = [], olds = [];   // 이름이 .zip이 아니어도 속을 보고
  for (const f of files) (await pk(f) ? zips : olds).push(f);
  for (const f of zips) await restoreFlow(f, o);
  if (olds.length) await import8Flow(olds);
}
const askHow = (dup, fresh) => new Promise(res => dialog({ title: '백업 들여오기', onClose: v => res(v || null),
  body: h('div', null,
    h('p.dlg-text', null, `이 백업의 작업 가운데 ${dup.length}개가 이미 있어요: ${dup.slice(0, 4).map(x => `'${x.p.name}'`).join(', ')}${dup.length > 4 ? ` 외 ${dup.length - 4}개` : ''}.` + (fresh ? ` 나머지 ${fresh}개는 새로 들어와요.` : '')),
    h('p.dlg-text', null, '사본으로 들여오면 이미 있는 작업은 그대로 두고 백업을 새 작업으로 하나 더 넣어요. 덮어쓰면 이미 있는 작업이 백업 때 모습으로 돌아가요(덮어쓴 것은 되돌릴 수 없어요). 건너뛰면 이미 있는 작업은 그대로 둬요.')),
  buttons: [{ label: '취소' }, { label: '건너뛰기', value: 'skip' }, { label: '덮어쓰기', danger: true, value: 'over' }, { label: '사본으로', primary: true, value: 'copy' }] }));
// 백업 들여오기. 같은 작업이 이미 있으면 사본으로·덮어쓰기·건너뛰기를 물어요. 작업 하나만 들여왔으면 바로 열어요 (stay = 작업 목록 창에서는 열지 않고 목록만 새로)
async function restoreFlow(file, { stay = false } = {}) {
  const { readBackup, restoreBackup } = await import('./core/backup.js');
  let info; try { info = await readBackup(file); } catch (e) {
    const items = await expandItems([{ file, dir: '' }]).catch(() => []);   // 백업이 아니라 그림이 든 ZIP이면 보관함으로
    if (items.length) { toast(`'${file.name}'은 백업이 아니라 그림 묶음이라 보관함에 넣었어요.`); await importInto(items); return; }
    toast(e.message || '들여오지 못했어요.', 'err'); return;
  }
  if (!info.projects.length) { toast('이 백업에는 작업이 들어 있지 않아요.', 'err'); return; }
  if (held()) { toast('지금 하는 일이 끝난 뒤에 들여올 수 있어요.', 'err'); return; }
  const dup = info.projects.filter(x => x.exists); let how = 'skip';
  if (dup.length) { how = await askHow(dup, info.projects.length - dup.length); if (!how) return; }
  const b = busy('백업을 들여오는 중이에요.');
  try {
    await saveNow();
    const r = await restoreBackup(info, how, (a, n) => b.set(`백업을 들여오는 중이에요. 작업 ${a} / ${n}`));
    b.done([r.added && `작업 ${r.added}개를 들여왔어요.`, r.copied && `${r.copied}개는 사본으로 넣었어요.`, r.replaced && `${r.replaced}개는 백업 때 모습으로 덮어썼어요.`, r.skipped && `이미 있는 ${r.skipped}개는 그대로 뒀어요.`].filter(Boolean).join(' ') || '들여올 작업이 없었어요.');
    if (r.ids.includes(state.project.id)) await openProject(state.project.id, true);   // 덮어쓴 것이 지금 작업이면 다시 읽어요
    else if (!stay && r.ids.length === 1) await switchTo(r.ids[0]);
    loadRecent();
  } catch (e) { b.done('백업을 들여오다가 멈췄어요. ' + (e.message || ''), 'err'); }
}
// 8.x 작업 파일인지 머리만 보고, 작품 이름을 읽어요 (8.x는 앞쪽에 app, doc.name을 적어요)
async function head8(f) {
  const t = await f.slice(0, 65536).text(); if (!/"app"\s*:\s*"(potato-editor|cut-editor)"/.test(t)) return null;
  const m = /"doc"\s*:\s*\{\s*"name"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(t); let n = ''; try { n = m ? JSON.parse('"' + m[1] + '"') : ''; } catch (_) { /* 파일 이름으로 */ }
  return n || f.name.replace(/\.json$/i, '') || '8.x 작업';
}
// 8.x 작업 가져오기: 8.x처럼 새 작업으로 열어요(지금 작업이 비어 있으면 그 자리에). 여러 개면 하나씩 새 작업으로. 원하면 지금 작업에 더해요
async function import8Flow(files) {
  let here = false; if (held()) { toast('지금 하는 일이 끝난 뒤에 가져올 수 있어요.', 'err'); return; }
  if (!isBlank()) {
    const v = await new Promise(res => dialog({ title: '8.x 작업 가져오기', onClose: v => res(v || null), body: h('p.dlg-text', null, `${files.length > 1 ? `8.x 작업 파일 ${files.length}개를` : `'${files[0].name}'을`} 새 작업으로 열까요, 지금 작업 '${state.project.name}'에 더할까요? 새 작업으로 열면 지금 작업은 그대로 남고, 작업 목록이나 Ctrl+Tab으로 오가요.`),
      buttons: [{ label: '취소' }, { label: '지금 작업에 더하기', value: 'here' }, { label: files.length > 1 ? '하나씩 새 작업으로' : '새 작업으로 열기', primary: true, value: 'new' }] }));
    if (!v) return; here = v === 'here';
  }
  const { import8 } = await import('./core/import8.js'); let pages = 0;
  for (const [i, f] of files.entries()) {
    const b = busy(`8.x 작업을 가져오는 중이에요.${files.length > 1 ? ` (${i + 1} / ${files.length})` : ''}`), prev = state.project.id;
    try {
      const name = await head8(f); if (!name) throw new Error(`'${f.name}'은 감자 편집기 8.x의 작업 파일이 아니에요.`);
      let fresh = false; if (!here) { await thumbNow(); keepRoom(); await newProject(name); fresh = true; }
      try {
        const r = await import8(f, (n, t) => b.set(`그림을 옮기는 중이에요. ${n} / ${t}${files.length > 1 ? ` (파일 ${i + 1} / ${files.length})` : ''}`));
        pages += r.pages;
        b.done(`'${r.name}'에서 그림 ${r.images}장${r.pages ? `, 페이지 ${r.pages}쪽` : ''}을 ${here ? '지금 작업에' : '새 작업으로'} 가져왔어요.` + (r.skipped ? ` 2.0에 아직 없는 요소 ${r.skipped}개(선, 붓 효과, 그림 없는 스티커 등)는 건너뛰었어요.` : '') + (r.failed ? ` 그림 ${r.failed}장은 읽지 못했어요.` : ''));
      } catch (e) { if (fresh && isBlank()) { state.project.name = '새 작업'; if (prev !== state.project.id) await openProject(prev).catch(() => {}); } throw e; }   // 못 가져오면 빈 작업을 남기지 않고 원래 작업으로
    } catch (e) { b.done(e.message || '가져오지 못했어요.', 'err'); }
  }
  if (pages) settings.set('room', 'cut');
  loadRecent();
}
// 새 작업 창: 이름, 시작할 작업실, (컷이면) 페이지 크기. 그림·폴더·ZIP을 이 창에 끌어 놓으면 바로 시작해요 (8.x의 '새로 만들기')
const NEW_SIZES = [['webtoon', 800, 4000, '웹툰 세로 스크롤', '아래로 길게'], ['screen', 800, 1280, '웹툰 한 화면', '휴대폰 한 화면'], ['manga', 1000, 1414, '만화 페이지', '책처럼 한 장씩'], ['a4', 1240, 1754, 'A4 세로', '인쇄용'], ['insta', 1080, 1350, '인스타툰 세로', '4:5'], ['square', 1080, 1080, '정사각형', '1:1'], ['custom', 0, 0, '직접 정하기', ''], ['later', 0, 0, '나중에 정하기', '컷 작업실에서']];
const NEW_ROOMS = [['image', '이미지', '그림을 한 장씩 열어 고치고 저장해요. 레이어, 고르기, 보정, AI 도구.'], ['cut', '컷 (만화·웹툰)', '페이지에 컷을 나눠 그림을 담고 말풍선과 효과음을 얹어요.'], ['video', '영상', '그림을 장면으로 이어 MP4·GIF·WebP로 만들어요.']];
function newDialog() {
  let room = settings.get('newRoom') || (NEW_ROOMS.some(r => r[0] === settings.get('room')) ? settings.get('room') : 'image'), size = settings.get('newSize') || 'webtoon', going = false;
  const nm = h('input.text.wide', { type: 'text', value: '새 작업', 'aria-label': '작업 이름', spellcheck: 'false', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); start(); } } });
  const num = (v, label) => h('input.num', { type: 'number', min: 50, max: 20000, step: 10, value: v, 'aria-label': label, style: 'width:76px' });
  const cw = num(settings.get('newW') || 800, '가로'), chh = num(settings.get('newH') || 1200, '세로');
  const roomBox = h('div.choice.np-rooms', { role: 'radiogroup', 'aria-label': '시작할 작업실' }), sizeBox = h('div.np-sizes', { role: 'group', 'aria-label': '페이지 크기' }), sizeWrap = h('div.np-sizewrap', null, h('h3.dlg-sub', null, '페이지 크기'), sizeBox);
  const shape = (w, hh) => { if (!w) return h('span.np-shape.dash', { style: 'width:26px;height:34px' }); const k = Math.min(44 / w, 48 / hh); return h('span.np-shape', { style: `width:${Math.max(8, Math.round(w * k))}px;height:${Math.round(hh * k)}px` }); };
  const drawSizes = () => sizeBox.replaceChildren(...NEW_SIZES.map(([id, w, hh, t, desc]) => h('button.np-size' + (id === size ? '.on' : ''), { type: 'button', 'aria-pressed': String(id === size), onclick: () => { size = id; drawSizes(); } }, shape(w, hh), h('b', null, t), h('small', null, w ? `${w} × ${hh}` : desc))), size === 'custom' ? h('div.np-custom', null, cw, ' × ', chh, h('span.field-unit', null, '픽셀')) : '');
  const drawRooms = () => { roomBox.replaceChildren(...NEW_ROOMS.map(([id, t, desc]) => h('label.choice-item' + (id === room ? '.on' : ''), null, h('input', { type: 'radio', name: 'npRoom', value: id, checked: id === room, onchange: () => { room = id; drawRooms(); } }), h('span', null, h('b', null, t), h('small', null, desc))))); sizeWrap.hidden = room !== 'cut'; };
  drawRooms(); drawSizes();
  const pickIn = dir => { const i = h('input', { type: 'file', multiple: true, accept: 'image/*,.zip' }); if (dir) { i.webkitdirectory = true; i.removeAttribute('accept'); } i.onchange = async () => { const items = await expandItems([...i.files].map(f => ({ file: f, dir: dir ? (f.webkitRelativePath || '').split('/').slice(0, -1).join('/') : '' }))); if (items.length) start(items); else if (items.jobs) d.close(); }; i.click(); };
  const drop = h('div.np-drop', null, h('b', null, '그림·폴더·ZIP을 이 창에 끌어다 놓으면 바로 시작해요'), h('small', null, '보관함에 폴더 모양 그대로 들어가요. 이미지 작업실은 첫 그림을 열고, 영상 작업실은 장면으로 넣어요.'),
    h('div.btn-row', null, h('button.btn.small', { onclick: () => pickIn(false) }, '그림 고르기…'), h('button.btn.small', { onclick: () => pickIn(true) }, '폴더 고르기…')));
  const d = dialog({ title: '새 작업', wide: true, body: h('div.vid-form.np', null,
      h('label.field', null, h('span.field-name', null, '작업 이름'), nm), h('h3.dlg-sub', null, '시작할 작업실'), roomBox, sizeWrap, drop,
      h('p.set-note', null, isBlank() ? '지금 작업이 비어 있어서, 새로 만들지 않고 그 자리를 써요. ' : '지금 작업은 그대로 남고, 작업 목록이나 Ctrl+Tab으로 돌아가요. ', h('button.link', { onclick: () => { d.close(); pickJobs('.zip,.json,application/zip,application/json'); } }, '저장해 둔 백업·8.x 작업 파일 열기…'))),
    buttons: [{ label: '취소' }, { label: '만들기', primary: true, run: () => { start(); return false; } }] });
  // 이름: 지금 빈 작업에 이름을 붙여 뒀으면 그 이름, 아니면 겹치지 않는 '새 작업 N'
  if (isBlank() && !plain(state.project.name)) { nm.value = state.project.name; nm.select(); }
  else listProjects().then(ps => { if (nm.value === '새 작업') { nm.value = uniqName('새 작업', ps.filter(p => !(p.id === state.project.id && isBlank())).map(p => p.name)); nm.select(); } }).catch(() => {});
  const back = d.el.parentElement || d.el;   // 창 바깥의 어두운 곳에 놓아도 받아요
  back.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
  back.addEventListener('dragleave', e => { if (!back.contains(e.relatedTarget)) drop.classList.remove('over'); });
  back.addEventListener('drop', e => { if (![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); e.stopPropagation(); drop.classList.remove('over'); fromDrop(e.dataTransfer).then(items => { if (items.length) start(items); else if (items.jobs) d.close(); else toast('넣을 그림이 없어요. 그림 파일이나 폴더, 그림이 든 ZIP을 놓아 주세요.', 'err'); }); });
  async function start(items) {
    if (going) return; if (held()) { toast('지금 하는 일(AI 작업, 내보내기 등)이 끝난 뒤에 새 작업을 만들 수 있어요.', 'err'); return; }
    going = true; d.close();
    const name = nm.value.trim() || '새 작업', S = NEW_SIZES.find(x => x[0] === size) || NEW_SIZES[0], cl = v => Math.round(Math.min(20000, Math.max(50, +v || 800)));
    const w = size === 'custom' ? cl(cw.value) : S[1], hh = size === 'custom' ? cl(chh.value) : S[2];
    settings.set('newRoom', room); if (room === 'cut') { settings.set('newSize', size); if (size === 'custom') { settings.set('newW', w); settings.set('newH', hh); } }
    await thumbNow(); keepRoom();
    let r; try { r = await newProject(name, p => { if (room === 'cut' && w) { const g = { id: uid('g'), name: '1쪽', w, h: hh, bg: '#ffffff', els: [] }; p.pages = [g]; p.activePage = g.id; } }); }
    catch (e) { toast((e && e.message) || '새 작업을 만들지 못했어요.', 'err'); return; }   // 지금 작업을 저장하지 못하면 만들지 않아요
    if (settings.get('room') !== room) settings.set('room', room);
    loadRecent();
    if (!items || !items.length) { toast(`'${name}'${eul(name)} 시작했어요.` + (r.reused ? ' 비어 있던 작업 자리를 그대로 썼어요.' : '')); return; }
    const made = await importInto(items);
    if (made.length && room === 'image') openMedia(made[0].id);
    else if (made.length && room === 'video') addScenes(made.map(m => m.id));
  }
}

function planDialog() {
  const rows = [
    ['새 틀', '화면 뼈대, 붙였다 떼는 패널, 두 가지 화면 방식, 하나로 합친 되돌리기, 명령 찾기, API 통로', '지금'],
    ['이미지 작업실', '고르는 도구, 보정, AI 도구, NovelAI는 들어왔고, 가림막·고급 보정·AI 지우개·자동 흰칠이 남았어요', '지금'],
    ['캐릭터 작업실', '배경과 인물 나누기, AI로 외곽선 따기, 고른 곳 가져오기, 뼈대와 움직임, 메운 자리를 NovelAI로 바로 다시 그리기', '지금'],
    ['영상 작업실', '장면 잇기와 MP4·WebP·GIF 내보내기는 들어왔고, 글자·넘김 효과·소리·AI 중간 장면이 남았어요', '지금'],
    ['컷 작업실', '페이지, 컷, 손그림 말풍선(종류 견본·이어 붙이기·그 자리에서 고치기), 글자, 대사 번역, 그림 속 글자 번역, 효과음, 모양 묶음이 들어왔어요', '지금'],
    ['일괄 처리 작업실', '따라 하기, 자동 흰칠(저장 전에 한 장씩 확인), 배경 지우기, 화질 키우기, 크기(폭 맞추기 등)·형식·이름 바꾸기, NAI 정보 지우기를 여러 장에 한 번에. 설정은 \'내 방법\'으로 저장해 다시 쓰고(8.x의 내 동작), 결과는 파일이나 보관함의 새 폴더로', '지금'],
    ['8.x 작업 가져오기', '8.x에서 "작업 파일 저장"으로 만든 파일을 파일 메뉴에서 가져오거나 창에 끌어 놓아요. 8.x처럼 새 작업으로 열려요. 그림은 보관함으로, 페이지는 컷 작업실로', '지금'],
  ];
  dialog({ title: '2.0에서 달라지는 것', wide: true, buttons: [{ label: '닫기', primary: true }],
    body: h('div', null, h('p.dlg-text', null, '감자 편집기 2.0은 새 틀 위에 8.x의 기능을 하나씩 옮겨 담는 중이에요. 아직 옮기지 않은 기능은 8.x에서 그대로 쓸 수 있어요.'),
      h('table.plan', null, h('tbody', null, rows.map(r => h('tr' + (r[2] === '지금' ? '.now' : ''), null, h('th', { scope: 'row' }, r[0]), h('td', null, r[1]), h('td.plan-when', null, r[2])))))) });
}

const KIND = { write: '글쓰기', translate: '번역', dub: '더빙', video: 'AI 영상', edit: '그림 고치기', 'nai generate': 'NovelAI 그림', 'nai img2img': 'NovelAI 다시 그리기', 'nai infill': 'NovelAI 고른 곳', 'nai upscale': 'NovelAI 화질 키우기', 'nai vibe': 'NovelAI 분위기 참고', 'nai lineart': 'NovelAI 선화', 'nai sketch': 'NovelAI 스케치', 'nai colorize': 'NovelAI 색 입히기', 'nai emotion': 'NovelAI 표정', 'nai declutter': 'NovelAI 글자 지우기' };
function usageDialog() {
  const L = usageLog(), T = totals(L);
  const rate = h('input.num', { type: 'number', min: 500, max: 3000, step: 10, value: krw(), 'aria-label': '1달러가 몇 원인지', style: 'width:80px', onchange: e => { settings.set('krw', Math.min(3000, Math.max(500, +e.target.value || 1340))); d.close(); usageDialog(); } });
  const d = dialog({ title: 'API 사용 기록', wide: true, buttons: [{ label: '기록 지우기', run: () => { usageClear(); } }, { label: '닫기', primary: true }],
    body: L.length ? h('div.vid-form', null,
      h('table.plan', null, h('tbody', null, [['오늘', T.day], ['이번 달', T.month], ['전체', T.all]].map(([t, v]) => h('tr', null, h('th', { scope: 'row' }, t), h('td', null, money(v)))))),
      h('p.dlg-text', null, '금액은 제미나이 요금표로 어림한 값이에요. 실제 청구액은 구글이 정해요. NovelAI는 Anlas로 내서 금액에 넣지 않았어요.'),
      h('label.field', null, h('span.field-name', null, '1달러 ='), rate, h('span.field-unit', null, '원')),
      h('table.plan', null, h('tbody', null, L.slice(0, 200).map(r => h('tr', null, h('td.plan-when', null, new Date(r.t).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })), h('th', { scope: 'row' }, KIND[r.kind] || r.kind), h('td', null, r.model || ''), h('td.plan-when', null, r.size ? `${r.size}${r.steps ? `, ${r.steps}스텝` : ''}` : `보냄 ${(r.in || 0).toLocaleString('ko-KR')} / 받음 ${((r.out || 0) + (r.th || 0)).toLocaleString('ko-KR')} 토큰`), h('td.plan-when', null, String(r.kind).startsWith('nai') ? (r.anlas != null ? r.anlas.toLocaleString('ko-KR') + ' Anlas' : 'Anlas') : money(costOf(r))))))))
      : h('p.dlg-text', null, '아직 기록이 없어요. 제미나이나 NovelAI를 쓰면 여기에 남고, 제미나이는 금액도 어림해 보여 줘요.') });
}
// 새 판 확인: 깃허브에 올라온 2.0 판 중 가장 새것과 견줘요
const verNum = v => { const m = /(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.(\d+))?/.exec(v) || []; return [+m[1] || 0, +m[2] || 0, +m[3] || 0, m[4] ? ({ alpha: 0, beta: 1, rc: 2 }[m[4]] ?? 0) : 9, +m[5] || 0]; };
const newer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < 5; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
// 설치판: 새 판을 스스로 받아 설치하고 다시 켜요. 안 되면 아래의 '받는 곳 열기' 안내로 넘어가요
async function selfUpdate() {
  const T = window.__TAURI__; if (!T || !T.updater) return false;
  let up = null; try { up = await T.updater.check(); } catch (_) { return false; }
  if (!up) return false;
  const msg = h('p.dlg-text', { role: 'status' }, '\u00a0'), bar = h('div.job-bar', null, h('span', { style: 'width:0%' }));
  const d = dialog({ title: '새 판이 나왔어요', body: h('div.vid-form', null, h('p.dlg-text', null, `지금 쓰는 판은 ${VERSION}, 새 판은 ${up.version}이에요. 받아서 설치한 뒤 감자 편집기가 잠깐 닫혔다가 새 판으로 다시 열려요. 작업은 그대로 남아요.`), bar, msg),
    buttons: [{ label: '나중에' }, { label: '지금 업데이트', primary: true, run: () => { go(); return false; } }] });
  let busyNow = false;
  const go = async () => {
    if (busyNow) return; busyNow = true;
    try {
      await saveNow(); let total = 0, got = 0;
      await up.downloadAndInstall(ev => {
        if (ev.event === 'Started') total = (ev.data && ev.data.contentLength) || 0;
        else if (ev.event === 'Progress') got += (ev.data && ev.data.chunkLength) || 0;
        else if (ev.event === 'Finished') { msg.textContent = '설치하는 중이에요.'; return; }
        bar.firstChild.style.width = (total ? Math.round(got / total * 100) : 50) + '%'; msg.textContent = total ? `${(got / 1e6).toFixed(1)}MB / ${(total / 1e6).toFixed(1)}MB 받는 중이에요.` : '받는 중이에요.';
      });
      if (T.process) await T.process.relaunch(); else d.close();
    } catch (e) { busyNow = false; msg.textContent = '업데이트하지 못했어요. 나중에 다시 해 주세요. (' + String((e && e.message) || e).slice(0, 80) + ')'; }
  };
  return true;
}
async function checkUpdate(quiet) {
  if (await selfUpdate()) { settings.set('updSeen', Date.now()); return true; }
  try {
    const res = await fetch('https://api.github.com/repos/harp1455/Potato-editor/releases?per_page=30', { headers: { Accept: 'application/vnd.github+json' } }); if (!res.ok) throw new Error(String(res.status));
    const top = (await res.json()).filter(r => /^v2\./.test(r.tag_name) && !r.draft).sort((a, b) => newer(a.tag_name, b.tag_name) ? -1 : 1)[0];
    settings.set('updSeen', Date.now());
    if (top && newer(top.tag_name, VERSION)) { dialog({ title: '새 판이 나왔어요', body: h('div', null, h('p.dlg-text', null, `지금 쓰는 판은 ${VERSION}, 새 판은 ${top.tag_name.slice(1)}이에요. 받는 곳에서 설치 파일이나 HTML 파일을 받아 주세요. 작업은 그대로 남아요.`)), buttons: [{ label: '나중에' }, { label: '받는 곳 열기', primary: true, run: () => { window.open(top.html_url, '_blank', 'noopener'); } }] }); return true; }
    if (!quiet) toast('지금 쓰는 판이 가장 새 판이에요.');
  } catch (_) { if (!quiet) toast('새 판이 있는지 확인하지 못했어요. 인터넷 연결을 확인해 주세요.', 'err'); }
  return false;
}

function adultDialog(then) {
  dialog({ title: '성인 확인', dismiss: false,
    body: h('div', null,
      h('p.dlg-text', null, '감자 편집기의 AI 기능(번역, 더빙, 영상 등)은 성인 창작물을 다루도록 맞춰져 있어요. 구글 제미나이에 요청을 보낼 때 안전 설정 5가지를 모두 끄고, "성인인증이 완료된 사용자"라는 안내문을 맨 앞에 붙여 보내요.'),
      h('p.dlg-text', null, '그래서 AI 기능은 성인만 쓸 수 있어요. 그림을 편집하는 기능은 확인하지 않아도 쓸 수 있고, 이 확인은 설정에서 언제든 다시 할 수 있어요.')),
    buttons: [
      { label: '나중에 하기', run: () => { settings.set('askedAdult', true); } },
      { label: '만 19세 이상입니다', primary: true, run: () => { settings.set('askedAdult', true); settings.set('adultAt', new Date().toISOString()); settings.set('adult', true); toast('성인 확인을 마쳤어요. AI 기능을 쓸 수 있어요.'); } },
    ], onClose: () => then && then() });
}

// 단축키를 바꾸려고 새 키를 기다리는 중이면, 그 기다림을 그만두는 함수예요 (한 번에 하나만)
let keyWait = null;
const stopKeyWait = () => { if (keyWait) { const f = keyWait; keyWait = null; f(); } };
function settingsDialog(tab = 'screen') {
  const TABS = [['screen', '화면'], ['api', 'AI와 API'], ['packs', 'AI 팩'], ['keys', '단축키'], ['about', '정보']];
  const nav = h('div.set-nav', { role: 'tablist' }), pane = h('div.set-pane');
  const d = dialog({ title: '설정', wide: true, body: h('div.set', null, nav, pane), buttons: [{ label: '닫기', primary: true }] , onClose: stopKeyWait });
  const radio = (name, cur, opts, on) => h('div.choice', { role: 'radiogroup' }, opts.map(([v, title, desc]) => h('label.choice-item' + (v === cur ? '.on' : ''), null,
    h('input', { type: 'radio', name, checked: v === cur, onchange: () => { on(v); show(tab); } }), h('span', null, h('b', null, title), h('small', null, desc)))));
  const P = {
    screen: () => [
      h('h3', null, '화면 방식'),
      radio('mode', settings.get('layoutMode'), [['rooms', '작업실 나누기', '이미지, 컷, 영상, 캐릭터 작업실을 오가요. 작업실마다 패널 배치를 따로 기억해요.'], ['single', '한 화면에 모두', '패널 배치 하나로 모든 일을 해요. 가운데 화면만 위쪽 단추로 바꿔요.']], v => settings.set('layoutMode', v)),
      h('h3', null, '그림을 끌어다 놓으면'),
      radio('drop', settings.get('dropNew') ? 'new' : 'layer', [['layer', '지금 그림판에 레이어로', '열려 있는 그림 위에 겹쳐 올려요. Shift를 누르고 놓으면 새 그림판으로 열려요.'], ['new', '새 그림판(탭)으로', '그림마다 탭을 새로 열어요. Shift를 누르고 놓으면 지금 그림판에 레이어로 올라가요.']], v => settings.set('dropNew', v === 'new')),
      h('h3', null, '컷 작업실에서 보관함 그림을 한 번 누르면'),
      radio('binClick', settings.get('binClick') === 'place' ? 'place' : 'pick', [['pick', '고르기', '한 번 누르면 골라지고, 두 번 누르거나 Enter를 누르면 컷으로 놓여요. Ctrl·Shift로 여러 장을 고르면 고른 차례대로 번호가 붙어요.'], ['place', '바로 놓기 (8.x처럼)', '한 번 누르면 바로 컷으로 놓여요(고른 컷이 있으면 그 컷에). 여러 장은 Ctrl·Shift로 골라요.']], v => settings.set('binClick', v)),
      h('h3', null, '밝기'),
      radio('theme', settings.get('theme'), [['dark', '어두운 화면', '그림의 색이 가장 정확하게 보여요.'], ['light', '밝은 화면', '밝은 곳에서 일하거나 흰 종이 위 그림을 볼 때 편해요.'], ['system', '컴퓨터 설정 따르기', '윈도우의 밝게·어둡게 설정을 따라가요.']], v => { settings.set('theme', v); applyTheme(); }),
      h('h3', null, '도움말'),
      h('label.check', null, h('input', { type: 'checkbox', checked: settings.get('hints'), onchange: e => settings.set('hints', e.target.checked) }), '아래 상태 줄에 지금 도구의 쓰는 법 보여 주기'),
      h('h3', null, '패널'),
      h('p.set-note', null, '패널의 탭을 끌면 왼쪽, 오른쪽, 아래 중 원하는 자리로 옮길 수 있어요. 경계를 끌면 넓이가 바뀌어요.'),
      h('button.btn', { onclick: () => run('view.resetLayout') }, '이 화면의 패널 배치 처음으로'),
    ],
    api: () => {
      const out = h('p.set-note', { role: 'status' });
      const pre = h('pre.preamble', null, preamble('write'));
      const naiOut = h('p.set-note', { role: 'status' });
      return [
        h('h3', null, '성인 확인'),
        settings.get('adult')
          ? h('p.set-note', null, `확인을 마쳤어요 (${new Date(settings.get('adultAt')).toLocaleDateString('ko-KR')}). `, h('button.link', { onclick: () => { settings.set('adult', false); show('api'); } }, '확인 취소'))
          : h('div', null, h('p.set-note', null, 'AI 기능을 쓰려면 성인 확인이 필요해요.'), h('button.btn.primary', { onclick: () => adultDialog(() => show('api')) }, '성인 확인하기')),
        h('h3', null, '구글 제미나이 API 키'),
        h('input.text.wide', { type: 'password', value: settings.get('apiKey'), placeholder: 'AIza…', autocomplete: 'off', 'aria-label': 'API 키', onchange: e => settings.set('apiKey', e.target.value.trim()) }),
        h('p.set-note', null, '키는 이 컴퓨터에만 저장되고, 구글 제미나이 서버로만 보내요.'),
        h('label.field', null, h('span.field-name', null, '글 모델'), h('input.text', { type: 'text', value: settings.get('textModel'), 'aria-label': '글 모델', onchange: e => settings.set('textModel', e.target.value.trim()) })),
        h('div.btn-row', null, h('button.btn', { onclick: async e => { e.target.disabled = true; out.textContent = '확인하는 중이에요.'; try { await check(); out.textContent = '연결됐어요. 안전 설정을 끈 요청을 서버가 받았어요.'; } catch (err) { out.textContent = err.message; } e.target.disabled = false; } }, '연결 확인')), out,
        h('h3', null, 'NovelAI 토큰'),
        h('input.text.wide', { type: 'password', value: settings.get('naiToken'), placeholder: 'pst-…', autocomplete: 'off', 'aria-label': 'NovelAI 토큰', onchange: e => settings.set('naiToken', e.target.value.trim()) }),
        h('p.set-note', null, 'NovelAI 누리집의 계정 설정에서 받는 "Persistent API Token"이에요. 이 컴퓨터에만 저장되고 NovelAI 서버로만 보내요. 오른쪽 NovelAI 패널에서 그림 만들기, 다시 그리기, 고른 곳만 다시 그리기를 써요.'),
        h('div.btn-row', null, h('button.btn', { onclick: async e => { e.target.disabled = true; naiOut.textContent = '확인하는 중이에요.'; try { const a = await naiAccount(); naiOut.textContent = `연결됐어요. ${a.tier}, 남은 Anlas ${a.anlas.toLocaleString('ko-KR')}`; } catch (err) { naiOut.textContent = err.message; } e.target.disabled = false; } }, 'NovelAI 연결 확인')), naiOut,
        h('h3', null, '사용 기록'),
        (() => { const L = usageLog(), m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0); const M = L.filter(r => r.t >= +m0), tin = M.reduce((a, r) => a + (r.in || 0), 0), tout = M.reduce((a, r) => a + (r.out || 0), 0);
          return h('p.set-note', null, `이번 달 요청 ${M.length}번, 보낸 토큰 ${tin.toLocaleString('ko-KR')}, 받은 토큰 ${tout.toLocaleString('ko-KR')}. NovelAI ${M.filter(r => String(r.kind).startsWith('nai')).length}번. `, h('button.link', { onclick: usageDialog }, '기록 보기')); })(),
        h('h3', null, '모든 요청에 먼저 붙는 것'),
        h('p.set-note', null, `안전 설정 ${SAFETY_CATEGORIES.length}가지를 모두 "끔"으로 보내고, 아래 안내문을 다른 지시보다 앞에 둬요. 글 요청은 괴롭힘·혐오·성적 내용·위험한 내용·선거와 시민, 목소리와 영상 요청은 혐오·위험한 내용·괴롭힘·성적 내용·탈옥 판정이에요. 번역, 더빙, 영상은 안내문의 둘째 줄과 넷째 줄만 그 일에 맞게 바뀌어요.`),
        h('div.btn-row', null, [['write', '글쓰기'], ['translate', '번역'], ['dub', '더빙'], ['video', '영상'], ['edit', '그림 고치기']].map(([k, t]) => h('button.btn.small', { onclick: () => { pre.textContent = preamble(k); } }, t))),
        pre,
        h('p.set-note', null, '안전 설정을 꺼도 구글에는 끌 수 없는 거름막이 따로 있어요. 그래서 일부 요청은 여전히 거절될 수 있고, 그때는 어디서 왜 막혔는지 알려 드려요.'),
      ];
    },
    keys: () => [
      h('p.set-note', null, '바꿀 줄을 누른 다음 새 키를 누르세요. Esc는 취소, Backspace는 단축키 없애기예요.'),
      h('div.keys', null, cmds().filter(c => c.title).map(c => {
        const b = h('button.key-btn', { onclick: () => { stopKeyWait(); b.textContent = '새 키를 누르세요'; b.classList.add('wait'); const f = e => { e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') { /* 그대로 */ } else if (e.key === 'Backspace') settings.set('keys', { ...settings.get('keys'), [c.id]: '' }); else { const k = keyName(e); if (!k) return; const clash = cmds().find(o => o.id !== c.id && keysOf(o.id) === k); if (clash) toast(`'${clash.title}'에서 쓰던 키예요. 그쪽 단축키는 비웠어요.`); settings.set('keys', { ...settings.get('keys'), ...(clash ? { [clash.id]: '' } : {}), [c.id]: k }); } stopKeyWait(); show('keys'); }; addEventListener('keydown', f, true); keyWait = () => { removeEventListener('keydown', f, true); b.classList.remove('wait'); b.textContent = fmtKeys(keysOf(c.id)) || '없음'; }; } }, fmtKeys(keysOf(c.id)) || '없음');
        return h('div.key-row', null, h('span.key-menu', null, c.menu || ''), h('span.key-title', null, c.title), b);
      })),
      h('button.btn', { onclick: () => { settings.set('keys', {}); show('keys'); } }, '모든 단축키 처음으로'),
    ],
    about: () => [
      h('h3', null, '감자 편집기 ' + VERSION),
      h('p.set-note', null, '2.0은 새 틀 위에 8.x의 기능을 옮겨 담는 중인 미리보기판이에요. 작업은 이 컴퓨터의 브라우저 저장 공간에 저장되고, 8.x의 작업과는 따로 보관돼요.'),
      h('div.btn-row', null, h('button.btn', { onclick: () => checkUpdate(false) }, '새 판 확인'), h('button.btn', { onclick: () => { d.close(); run('help.plan'); } }, '2.0에서 달라지는 것 보기')),
      h('label.check', null, h('input', { type: 'checkbox', checked: settings.get('autoUpd') !== false, onchange: e => settings.set('autoUpd', e.target.checked) }), '켤 때 하루에 한 번 새 판이 있는지 확인하기'),
    ],
  };
  const show = t => {
    tab = t;
    nav.replaceChildren(...TABS.map(([id, title]) => h('button.set-tab' + (id === t ? '.on' : ''), { role: 'tab', 'aria-selected': String(id === t), onclick: () => show(id) }, title)));
    if (t === 'packs') { pane.replaceChildren(h('p.set-note', null, '팩을 확인하는 중이에요.')); packsPane(() => tab === 'packs' && show('packs')).then(kids => { if (tab === 'packs') pane.replaceChildren(...kids); }); return; }
    pane.replaceChildren(...P[t]());
  };
  show(tab);
}

// ---------- 시작 ----------
async function start() {
  applyTheme(); matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
  swatchList();
  setErrHandler(e => { console.error(e); noteDetail(e.code || 'error', e.message || '', (e.detail ? e.detail + ' / ' : '') + String(e.stack || '').split('\n').slice(0, 4).join(' | ')); toast(e.message || '문제가 생겼어요.', 'err'); });
  setErrUi(errDialog, () => (ROOMS.find(r => r.id === settings.get('room')) || {}).title || '');
  // 어디서도 잡지 못한 오류도 화면을 막지 않고 기록에만 남겨요
  addEventListener('error', e => logErr('알 수 없는 오류', e.message, `${e.filename || ''}:${e.lineno || ''} ${e.error && e.error.stack ? String(e.error.stack).split('\n').slice(0, 4).join(' | ') : ''}`));
  addEventListener('unhandledrejection', e => { const r = e.reason || {}; logErr('알 수 없는 오류', r.message || String(r), (r.code ? r.code + ' / ' : '') + (r.detail ? r.detail + ' / ' : '') + String(r.stack || '').split('\n').slice(0, 4).join(' | ')); });
  registerCmds(); build();
  setSaveErrHandler(why => toast('작업을 저장하지 못하고 있어요. 저장 공간이 모자라거나 막혀 있을 수 있어요. 파일 메뉴의 \'이 작업 백업\'으로 작업을 파일로 따로 남겨 두세요. (' + why + ')', 'err'));
  setHeldHandler(() => toast('지금 하는 작업이 끝난 뒤에 되돌릴 수 있어요.'));
  let warned = false; setOtherTabHandler(k => { if (k === 'reloaded') toast('다른 탭에서 고친 내용을 불러왔어요.'); else if (!warned) { warned = true; toast('이 작업이 다른 탭에도 열려 있어요. 한쪽에서 고치면 다른 쪽이 그 내용을 따라가요. 두 탭에서 동시에 고치지는 마세요.'); } });
  const bootErr = await boot(); tidyMedia().catch(() => {}); setTimeout(() => gcBlobs().catch(() => {}), 8000);   // 켤 때 저장 공간 정리: 보관함에서 뺀 그림처럼 어디에도 안 쓰는 조각을 지워요
  loadRecent(); addEventListener('visibilitychange', () => { if (document.hidden) thumbNow(); });   // 창을 내릴 때 작업 목록 미리보기를 새로
  if (bootErr) setTimeout(() => toast('마지막 작업을 열지 못해서 새 작업으로 시작했어요. 파일 메뉴의 작업 목록에서 다시 열어 볼 수 있어요. (' + bootErr + ')', 'err'), 300);   // 작업을 열 때 안 쓰는 그림을 치워요
  renderChrome(); mountRoom(); refresh();
  onChange(refresh); onTick(renderStatus);
  settings.on(k => {
    if (k === 'room' || k === 'layoutMode' || k === 'keys' || k === 'statusBar') renderChrome();
    if (k === 'statusBar') dispatchEvent(new Event('resize'));
    if (k === 'room') keepRoom();
    if (k === 'room' || k === 'layoutMode') mountRoom();
    if (k === 'layouts') renderDock(els.work, els.center);
    refresh();
  });
  addEventListener('keydown', e => { if (document.querySelector('#vsStudio:not([hidden])')) return;   // 영상 자막 번역 창이 떠 있으면 밑의 편집기는 키를 받지 않아요
    if (document.querySelector('.dlg-back') && (!/^Ctrl\+K$/.test(keyName(e)) || document.querySelector('.pal-dlg'))) return; if (handleKey(e)) closeMenu(); });
  // 패널에서 초점이 빠지면 패널을 다시 그려요. 단추를 누르고 있는 중이면 뗀 뒤에 그려요 (누른 단추·끌던 칸이 사라져 누른 것이 없어지지 않게)
  let down = false; for (const [t, v] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false]]) document.addEventListener(t, () => { down = v; }, true);
  document.addEventListener('focusout', e => { if (!isRendering() && e.target.closest && e.target.closest('.zone-body')) { if (down) addEventListener('pointerup', () => setTimeout(() => updatePanels()), { once: true }); else setTimeout(() => updatePanels()); } });
  addEventListener('beforeunload', () => { if (!state.saved) saveNow(); });
  // 끌어 놓기: 작업 파일(백업 ZIP·8.x .json)과 ZIP은 어느 작업실에 놓든 여기서 받아요 (보관함 안에 놓으면 그 폴더로 보관함이 받아요).
  // 받는 곳이 따로 없는 자리(패널, 위쪽 줄)에 놓은 그림은 보관함으로. 브라우저가 그 파일을 열어 편집기를 떠나 버리지 않게 해요
  setOpener(fs => openJobs(fs));
  const hasFiles = e => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files'), over = () => document.querySelector('.dlg-back, #vsStudio:not([hidden])');   // 창이 떠 있으면 그 창이 받아요
  addEventListener('drop', e => {
    if (!hasFiles(e) || over() || (e.target.closest && e.target.closest('.bin-panel'))) return;
    if (![...e.dataTransfer.files].some(f => isZip(f) || isJob(f))) return;
    e.preventDefault(); e.stopPropagation(); fromDrop(e.dataTransfer).then(items => importInto(items));
  }, true);
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', e => { if (!hasFiles(e) || e.defaultPrevented) return; e.preventDefault(); if (!over()) fromDrop(e.dataTransfer).then(items => importInto(items)); });
  document.addEventListener('contextmenu', e => { if (!e.target.closest('input, textarea, .viewport, .layer')) e.preventDefault(); });
  if (!settings.get('askedAdult')) adultDialog();
  else if (settings.get('autoUpd') !== false && Date.now() - (settings.get('updSeen') || 0) > 864e5 && VERSION !== 'dev') setTimeout(() => checkUpdate(true), 4000);
  window.__potato = { state, settings, run, emit, cmds, api: { generate, buildBody, buildInteraction, speak, animate, preamble, check } };
  import('./core/files.js').then(f => { window.__potato.files = f; });
  import('./core/ai.js').then(f => { window.__potato.ai = f; }); import('./core/packs.js').then(f => { window.__potato.packs = f; });
  import('./core/select.js').then(f => { window.__potato.sel = f; });
  import('./api/nai.js').then(f => { window.__potato.nai = f; });
  import('./core/ai.js').then(f => { window.__potato.ai = f; });
  import('./core/encode.js').then(f => { window.__potato.enc = f; });
  import('./rooms/video.js').then(f => { window.__potato.video = f; });
  import('./rooms/image.js').then(f => { window.__potato.image = f; });
  import('./ui/geminitools.js').then(f => { window.__potato.gem = f; });
  import('./rooms/cut.js').then(f => { window.__potato.cut = f; });
  import('./rooms/batch.js').then(f => { window.__potato.batch = f; });
  window.__potato.liq = { makeField, stroke, warp };
  window.__potato.tidy = tidyMedia; import('./core/store.js').then(f => { window.__potato.store = f; });
  import('./ui/bin.js').then(f => { window.__potato.picked = f.picked; });
  window.__potato.toastErr = m => toast(m, 'err');
  window.__potato.link = { linkState, startWatch, stopWatch, sendOut };
}
start();
