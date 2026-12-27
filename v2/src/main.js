import { mcpPanel } from './mcp.js';
import { NS, APP_NAME } from './core/brand.js';
import { h, icon, fmtKeys } from './ui/dom.js';
import { settings } from './core/settings.js';
import { jo } from './core/josa.js';
import { addCmd, cmds, cmd, run, handleKey, keysOf, keyName, baseKey, setErrHandler, isApp, browserTakes, roomOf as roomOfCmd, aliasOf, nameOf, clashOf, canRun, awayRoom, LAB, labOn, dropped } from './core/cmd.js';
import { state, canvasOf, tidyMedia, gcBlobs, boot, onChange, onTick, emit, commit, undo, redo, canUndo, canRedo, saveNow, saveSure, setSaveErrHandler, setHeavyHandler, setHeldHandler, setTellHandler, setOtherTabHandler, newProject, openProject, listProjects, deleteProject, isBlank, recentIds, setRecentOrder, renameProject, copyProject, idb, uid, ensureBitmap, held, heldWhat } from './core/store.js';
import { jobs } from './core/ai.js';
import { sel } from './core/select.js';
import { showMenu, closeMenu, cmdItem, toast, dialog, confirmBox, palette, busy, setErrUi, askText, actToast, focusActToast } from './ui/overlay.js';
import { errLog, errClear, errText, logErr, noteDetail } from './core/errlog.js';
import { mbText as fitMb } from './core/fitsize.js';   // 크기 글 (검수 98)
import { renderDock, updatePanels, isRendering, togglePanel, hasPanel, folded, foldZone, focusOn, toggleFocus } from './ui/dock.js';
import { menuOf, menusFor, aiCmds, subOf } from './ui/menus.js';
import { topFit } from './ui/topfit.js';   // 위쪽 줄: 자리가 모자라면 덜 중요한 것부터 줄여요 (검수 76)
import { whyNot } from './core/cmd.js';
import './ui/whynot.js';   // 흐린 명령의 까닭: 명령마다 적지 않은 것은 지금 상태를 보고 알려요 (검수 57)
import { PANELS } from './ui/panels.js';
import { imageRoom, registerImageCmds, setMenuItem, openMedia, flatten } from './rooms/image.js';
import { cutRoom, registerCutCmds, renderPage } from './rooms/cut.js';
import { registerBinCmds, importInto } from './ui/bin.js';
import { askLeave } from './ui/leave.js';
import { batchRoom, registerBatchCmds } from './rooms/batch.js';
import { registerR2Cmds } from './ui/r2.js';
import { videoRoom, registerVideoCmds, addScenes, placeFromBin, TPRE } from './rooms/video.js';
import { registerGeminiCmds } from './ui/geminitools.js';
import { registerVsubCmds } from './ui/vsub.js';
import { characterRoom, registerCharCmds } from './rooms/character.js';
import { registerAiCmds, packsPane, jobChip } from './ui/aitools.js';
import { openFontStore, loadMyFonts } from './ui/fontstore.js';
import { registerNaiInfo } from './ui/naiinfo.js';
import { registerApiCost } from './ui/apicost.js';
import { registerAutoBackup, startAutoBackup, backupPane } from './ui/autobackup.js';
import { askPersist } from './core/persist.js';
import { download, fromDrop, expandItems, setOpener, isZip, isJob } from './core/files.js';
import { costOf, money, totals, krw } from './core/cost.js';
import { registerLiquify, makeField, stroke, warp } from './ui/liquify.js';
import { check, generate, buildBody, buildInteraction, speak, animate, SAFETY_CATEGORIES, RETRY, usageLog, usageAll, usageClear, setUseTag } from './api/gemini.js';
import { geminiKey, setKey as setGeminiKey, loadKey, keyNote, keyPlace, keepMode, setKeep } from './core/gkey.js';   // 제미나이 키: 설치판은 보안 저장소에
import { modelPick } from './ui/modelpick.js';   // 요금이 보이는 모델 고르기
import { moveModels, modelName } from './core/models.js';
import { guardClose, beforeClose } from './core/setkeep.js';   // 설정 한 벌 더(읽으면 바로 되살려요), 설치판은 닫기 전에 다 적기 (검수 55·122)

const VERSION = typeof __VERSION__ === 'string' ? __VERSION__ : 'dev';
const ROOMS = [imageRoom, cutRoom, videoRoom, batchRoom, characterRoom];
const ROOM_KEY = { image: 1, cut: 2, video: 3, character: 4, batch: 5 };   // 알파와 같은 단축키
// 작업실 바꾸기에 보이는 작업실: 캐릭터는 실험실에서 켜야 생겨요
const shownRooms = () => ROOMS.filter(r => r.id !== 'character' || labOn('character'));
const roomOf = () => shownRooms().find(r => r.id === settings.get('room')) || imageRoom;

let live = null;      // 지금 가운데에 떠 있는 작업실
const els = {};

// ---------- 명령 ----------
function registerCmds() {
  addCmd({ id: 'file.new', title: '새 작업…', menu: '파일', keys: 'Ctrl+Alt+N', words: '만들기 이름 페이지 크기 웹툰', run: () => newDialog() });
  addCmd({ id: 'file.projects', title: '작업 목록…', menu: '파일', keys: 'Ctrl+Shift+O', words: '열기 최근 이름 바꾸기 복제 저장 공간', run: projectsDialog });
  // 작업 바꾸기: 설치판은 8.x처럼 Ctrl+Tab. HTML판은 브라우저가 Ctrl+Tab을 먼저 가져가서(브라우저 탭 넘기기) Tab 바로 위의 ` 글쇠(숫자 1 왼쪽)로 해요
  addCmd({ id: 'file.nextProject', title: '바로 전 작업으로', menu: '파일', keys: isApp() ? 'Ctrl+Tab' : 'Ctrl+`', words: '최근 작업 바꾸기 탭', run: () => cycle(1) });
  addCmd({ id: 'file.prevProject', title: '최근 작업을 거꾸로', menu: null, keys: isApp() ? 'Ctrl+Shift+Tab' : 'Ctrl+Shift+`', words: '최근 작업 바꾸기 탭', run: () => cycle(-1) });
  addCmd({ id: 'file.renameProject', title: '이 작업 이름 바꾸기…', menu: null, words: '작업 이름', run: async () => { const n = await askText('작업 이름 바꾸기', state.project.name, '바꾸기'); if (n) { await renameProject(state.project.id, n); loadRecent(); } } });
  addCmd({ id: 'file.copyProject', title: '이 작업 복제해서 열기 (번역판·수정판)', menu: null, words: '사본 복사 작업 번역', run: async () => { if (held() && !await askLeave('이 작업을 복제할 수 있어요')) return; const was = state.project.name, q = await copyProject(state.project.id, uniqName(was + ' 사본', (await listProjects()).map(x => x.name))); if (q && await switchTo(q.id)) toast(`'${q.name}'${eul(q.name)} 열었어요. 원래 작업은 작업 목록에 그대로 있고, 그림 파일은 두 작업이 함께 써요.`); } });
  registerImageCmds();
  registerBinCmds();
  registerAiCmds(() => settingsDialog('packs'));
  addCmd({ id: 'file.fonts', title: '글꼴 모음에서 받기…', menu: '파일', words: '폰트 글꼴 받기 설치 무료 고딕 명조 일본어 영문', run: () => openFontStore() });
  registerNaiInfo(); registerApiCost();
  registerLiquify();
  registerCharCmds();
  registerGeminiCmds();
  registerVsubCmds();
  registerVideoCmds();
  registerCutCmds();
  registerBatchCmds();
  registerR2Cmds();
  // 작업을 파일로: 백업 ZIP(그림까지 통째로)으로 남기고, 다른 컴퓨터나 나중에 들여와요. 8.x 작업 파일은 새 작업으로 가져와요
  addCmd({ id: 'file.backup', title: '이 작업 백업…', menu: '파일', group: 'import', words: '내보내기 저장 zip 옮기기 작업 파일', run: () => backup([state.project.id]) });
  addCmd({ id: 'file.backupAll', title: '모든 작업 백업…', menu: '파일', group: 'import', words: '내보내기 저장 zip 옮기기 전체', run: () => backup(null) });
  registerAutoBackup(() => settingsDialog('backup'));
  addCmd({ id: 'file.restore', title: '백업 들여오기…', menu: '파일', group: 'import', words: '불러오기 열기 zip 옮기기 되살리기 복원', run: () => pickJobs('.zip,application/zip') });
  // 작업(보관함·그림판·페이지·장면)을 이 컴퓨터에 저장해요. 이미지 작업실에서 그림판이 있으면 Ctrl+S는 '고친 그림판 모두 저장'(그림 파일)이 먼저라 메뉴에 키를 적지 않아요
  addCmd({ id: 'file.save', title: '작업 저장 (앱 안에만)', menu: '파일', keys: 'Ctrl+S', words: '지금 저장 작업 저장 이 컴퓨터 앱 안', showKeys: () => { const k = keysOf('file.save'), r = settings.get('room'); return k && cmds().some(o => o.id !== 'file.save' && roomOfCmd(o) === r && keysOf(o.id) === k && canRun(o)) ? '' : k; }, run: async () => { if (await saveNow()) toast('작업을 앱 안에 저장했어요. 평소에도 고칠 때마다 알아서 저장돼요. 그림 파일로 남기려면 이미지 작업실의 저장·내보내기를, 작업 전체를 파일로 남기려면 파일 메뉴의 이 작업 백업을 써요.'); else if (!state.saveErr) toast('저장하는 동안 내용이 바뀌었어요. 자동 저장이 끝날 때까지 기다려 주세요.'); else toast('저장하지 못했어요. 저장 공간이 모자라거나 막혀 있을 수 있어요. 파일 메뉴의 \'이 작업 백업\'으로 작업을 파일로 따로 남겨 두세요. (' + state.saveErr + ')', 'err'); } });
  addCmd({ id: 'edit.undo', title: '되돌리기', menu: '편집', keys: 'Ctrl+Z', enabled: canUndo, run: undo });
  addCmd({ id: 'edit.redo', title: '다시 하기', menu: '편집', keys: 'Ctrl+Shift+Z', enabled: canRedo, run: redo });
  addCmd({ id: 'app.settings', title: '설정…', menu: '편집', keys: 'Ctrl+,', run: () => settingsDialog() });
  addCmd({ id: 'view.palette', title: '명령 찾기…', menu: '보기', keys: 'Ctrl+K', words: '검색 찾기', run: palette });
  Object.entries(PANELS).forEach(([id, p]) => addCmd({ id: 'panel.' + id, title: p.title + ' 패널', menu: '보기', group: 'panel', checked: () => hasPanel(id), run: () => togglePanel(id) }));
  // 자리 접기: 탭은 그대로 두고 자리만 접어요. 작업실마다 따로 기억해요 (8.x의 왼쪽 패널·오른쪽 속성 칸 켜고 끄기)
  addCmd({ id: 'view.focus', title: '패널 모두 숨기기 (그림만 크게)', menu: '보기', group: 'fold', keys: 'Ctrl+\\', words: '집중 모드 넓게 접기 펼치기 전체', checked: focusOn, run: () => { const on = !focusOn(); toggleFocus(); if (on) toast(`패널을 모두 접었어요. ${fmtKeys(keysOf('view.focus'))}를 한 번 더 누르거나 가장자리의 패널 이름을 누르면 다시 펼쳐져요.`); } });
  addCmd({ id: 'view.foldLeft', title: '왼쪽 자리 접기', menu: '보기', group: 'fold', words: '패널 숨기기 펼치기', checked: () => folded('left'), run: () => foldZone('left') });
  addCmd({ id: 'view.foldRight', title: '오른쪽 자리 접기', menu: '보기', group: 'fold', words: '패널 숨기기 펼치기 속성', checked: () => folded('right'), run: () => foldZone('right') });
  addCmd({ id: 'view.status', title: '아래 상태 줄', menu: '보기', group: 'fold', words: '상태 표시줄 숨기기', checked: () => settings.get('statusBar') !== false, run: () => settings.set('statusBar', settings.get('statusBar') === false) });
  ROOMS.forEach(r => addCmd({ id: 'room.' + r.id, title: r.title + ' 작업실', menu: '보기', group: 'room', keys: 'Alt+' + ROOM_KEY[r.id], checked: () => settings.get('room') === r.id, run: () => settings.set('room', r.id) }));
  addCmd({ id: 'view.full', title: '전체 화면', menu: '보기', keys: 'F11', checked: () => !!document.fullscreenElement, run: async () => { const T = window.__TAURI__; try { if (T && T.window) { const w = T.window.getCurrentWindow(); await w.setFullscreen(!(await w.isFullscreen())); } else if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch (_) { toast('전체 화면으로 바꾸지 못했어요.', 'err'); } } });
  addCmd({ id: 'help.guide', title: '사용법', menu: '도움말', keys: 'F1', run: helpDialog });
  addCmd({ id: 'help.changes', title: '업데이트 기록', menu: '도움말', run: () => { const u = 'https://github.com/harp1455/Potato-editor/releases', T = window.__TAURI__; if (T && T.opener && T.opener.openUrl) T.opener.openUrl(u); else window.open(u, '_blank', 'noopener'); } });
  addCmd({ id: 'file.tidy', title: '안 쓰는 그림 정리', menu: '파일', group: 'bin', words: '용량 청소 붓 그리기 임시 저장 공간', run: async () => { const b = busy('안 쓰는 그림을 찾는 중이에요.'), r = await tidyMedia(), g = await gcBlobs().catch(() => ({ n: 0, bytes: 0 })), n = r.n + g.n, mb = fitMb(r.bytes + g.bytes); b.done(n ? `안 쓰는 그림과 조각 ${n}개를 지워 ${mb}를 비웠어요. 보관함에 보이는 그림과 되돌리기에 필요한 그림은 그대로예요.` : '지울 것이 없어요. 보관함에서 뺀 그림이나 붓으로 그린 흔적 같은 안 쓰는 그림은 켤 때와 작업을 지울 때도 저절로 정리돼요.'); } });
  addCmd({ id: 'help.errors', title: '오류 기록…', menu: '도움말', words: '로그 log 에러 거절', run: errDialog });
  // 단추 달린 알림('그래도 새로 넣기' 등)에 키보드로 가요. 명령 찾기가 떠 있는 동안 알림은 기다려요 (검수 71)
  addCmd({ id: 'view.toastAct', title: '방금 뜬 알림의 단추로 가기', menu: null, words: '알림 단추 알림 버튼 토스트 그래도 새로 넣기 키보드 누르기', enabled: () => !!actToast(), run: focusActToast });
  addCmd({ id: 'help.update', title: '새 판 확인', menu: '도움말', run: () => checkUpdate(false) });
  addCmd({ id: 'tool.swatches', title: '색 견본…', menu: '도구', group: 'color', words: '팔레트 색상 스포이드 palette', run: swatchDialog });
  addCmd({ id: 'help.usage', title: 'API 사용 기록', menu: '도움말', run: usageDialog });
  addCmd({ id: 'help.keys', title: '단축키 보기·바꾸기', menu: '도움말', run: () => settingsDialog('keys') });
  // 편집 메뉴: 지금 작업실의 잘라내기·복사·붙여넣기·복제·지우기·모두 고르기 (8.x처럼 작업실에 맞게). 이름과 키는 그 작업실 명령 것을 보여 줘요
  const hasSel = () => !!canvasOf() && sel.any;
  const EDIT = [['cut', '잘라내기', { image: 'layer.cut', cut: 'cut.cutEl' }], ['copy', '복사', { image: 'layer.copy', cut: 'cut.copy' }], ['paste', '붙여넣기', { image: 'layer.paste', cut: 'cut.paste' }],
    ['dup', '복제', { image: 'layer.dup', cut: 'cut.dup', video: 'video.dup' }], ['delete', '지우기', { image: () => (hasSel() ? 'sel.erase' : 'layer.delete'), cut: 'cut.delete', video: 'video.delete' }], ['all', '모두 고르기', { image: 'sel.all', cut: 'cut.selectAll', video: 'video.selectAll' }]];
  EDIT.forEach(([k, t, by]) => {
    const to = () => { const v = by[settings.get('room')]; return cmd(typeof v === 'function' ? v() : v) || null; };
    addCmd({ id: 'edit.' + k, get title() { const c = to(); return c ? c.title : t; }, menu: '편집', group: 'clip', nopal: true, enabled: () => { const c = to(); return !!c && canRun(c); }, why: () => { const c = to(); return c ? whyNot(c) : '이 작업실에서는 쓰지 않아요'; }, run: () => { const c = to(); if (c) run(c.id); }, showKeys: () => { const c = to(); return c ? keysOf(c.id) : ''; } });   // why: 그 작업실 명령의 까닭 (검수 57)
  });
  // 포테 스튜디오: 이미지 작업실의 Ctrl+D는 고르기 풀기만 (포토샵처럼, 비교표 확정). 레이어 복제는 Ctrl+J
  // 긴 메뉴는 같은 갈래를 옆으로 펼치는 작은 메뉴(▸)로 접어요 (720px 화면에서도 메뉴가 거의 다 보이게). 작업실이 이미 접어 둔 것은 그대로
  const FOLD = { '레이어': { adj: '보정', grp: '묶음', mask: '가림막', place: '자리 맞추기', canvas: '그림판 크기·돌리기·수평', merge: '합치기' }, AI: { sr: '화질 키우기', gemini: '제미나이', naiinfo: 'NAI 정보', rig: '캐릭터 움직이기' },
    '컷': { split: '컷 나누기', bubble: '말풍선', view: '화면·자석' }, '보기': { guide: '안내선·자', panel: '패널' }, '파일': { binSort: '보관함 차례 바꾸기', import: '백업·가져오기' } };
  const FOLD_ID = { 'cover.padUp': '흰칠 넓히기·흐리게', 'cover.padDown': '흰칠 넓히기·흐리게', 'cover.softUp': '흰칠 넓히기·흐리게', 'cover.softDown': '흰칠 넓히기·흐리게', 'cover.shapeReset': '흰칠 넓히기·흐리게', 'ai.censorCfg': '자동 흰칠 더', 'ai.censorFolder': '자동 흰칠 더', 'ai.censorClear': '자동 흰칠 더', 'ai.czClear': '자동 흰칠 더', 'ai.czLearn': '자동 흰칠 더', 'ai.czCompare': '자동 흰칠 더', 'cut.cz.white': '자동 흰칠 가리는 법', 'cut.cz.mosaic': '자동 흰칠 가리는 법', 'cut.cz.blur': '자동 흰칠 가리는 법',
    'ai.people': '레이어로 나누기', 'ai.peopleAuto': '레이어로 나누기', 'ai.bgSplit': '레이어로 나누기', 'ai.parts': '레이어로 나누기', 'cut.forward': '순서 바꾸기', 'cut.backward': '순서 바꾸기', 'cut.front': '순서 바꾸기', 'cut.back': '순서 바꾸기',
    'layer.top': '순서', 'layer.bottom': '순서', 'layer.up': '순서', 'layer.down': '순서',
    'layer.flipX': '뒤집기·돌리기', 'layer.flipY': '뒤집기·돌리기', 'layer.rot90': '뒤집기·돌리기', 'layer.toAll': '다른 그림판에도 넣기', 'layer.toFolder': '다른 그림판에도 넣기',
    'cut.cutEl': '요소 복사·붙여넣기', 'cut.copy': '요소 복사·붙여넣기', 'cut.paste': '요소 복사·붙여넣기', 'cut.dup': '요소 복사·붙여넣기', 'cut.newPage': '페이지', 'cut.dupPage': '페이지', 'cut.deletePage': '페이지', 'cut.overview': '페이지',
    'layer.rename': '레이어 정리', 'layer.clip': '레이어 정리', 'layer.lockA': '레이어 정리', 'layer.hide': '레이어 정리', 'layer.lock': '레이어 정리', 'layer.showAll': '레이어 정리', 'layer.editText': '글자·대사 고치기', 'layer.splitText': '글자·대사 고치기', 'layer.editEl': '글자·대사 고치기', 'canvas.toCut': '컷·영상 작업실로 보내기', 'video.sendImage': '컷·영상 작업실로 보내기',
    'cut.group': '묶기·가운데', 'cut.ungroup': '묶기·가운데', 'cut.centerX': '묶기·가운데', 'cut.addPic': '스티커·효과음', 'cut.sfxPack': '스티커·효과음', 'cut.sfx': '스티커·효과음', 'cut.export': '바로 저장', 'cut.exportAll': '바로 저장' };   // 레이어·컷 메뉴도 720px 화면에 들어가게 (레이어 메뉴 맨 위의 말풍선·효과음·도형·카메라 틀 넣기는 그대로)
  for (const c of cmds()) { const f = FOLD_ID[c.id] || (FOLD[c.menu] || {})[c.group]; if (f && !c.sub && c.title) c.sub = f; }
  // 사용법이나 8.x에서 쓰던 다른 이름으로도 명령 찾기(Ctrl+K)에서 찾게
  const SAME = { 'tool.wand': '마법봉 요술봉', 'tool.rect': '네모 사각형 고르기', 'tool.ellipse': '동그라미 원 고르기', 'tool.lasso': '올가미', 'tool.swatches': '스포이트 색 뽑기', 'canvas.extend': '캔버스 크기 그림판 크기', 'tool.cover': '흰칠 모자이크 가리기 붓', 'tool.cfill': '흰칠 채우기 메우기 테두리 안 수동 흰칠 모자이크 bucket', 'layer.dup': '복제 Ctrl+D', 'app.settings': '글씨 크기 글자 크기 글씨 크게 글자 크게 큰 글씨 글씨 확대' };   // 설정 > 화면의 글씨 크기도 찾게 (끝까지 써 보기 검증)
  for (const [id, w] of Object.entries(SAME)) { const c = cmd(id); if (c) c.words = ((c.words || '') + ' ' + w).trim(); }
  // 검수 56: 용량 맞추기·R2에 올릴 그림 준비를 '용량'·'MB'·'작게'·'카톡'·'webp'로도 찾게 (그 칸이 있는 창을 여는 명령에 붙여요)
  const FIT = '용량 맞추기 용량 줄이기 mb 메가 가볍게 작게 압축 카톡 카카오톡 트위터 webp 웹피';
  for (const [id, w] of Object.entries({ 'file.saveCfg': FIT, 'file.exportDlg': FIT, 'video.export': FIT, 'room.batch': FIT + ' 일괄 여러 장', 'batch.run': FIT, 'r2.deploy': FIT + ' 긴 쪽 줄이기 올릴 그림 준비', 'codes.open': FIT + ' 긴 쪽 줄이기 올릴 그림 준비' })) { const c = cmd(id); if (c) c.words = ((c.words || '') + ' ' + w).trim(); }
  setMenuItem(id => cmdItem(cmd(id)));
}

// ---------- 뼈대 ----------
function build() {
  const app = h('div.app');
  els.menubar = h('nav.menubar', { 'aria-label': '메뉴' });
  els.switch = h('div.room-switch', { role: 'tablist', 'aria-label': '작업실' });
  // 작업 이름: 누르면 최근 작업과 작업 목록 (8.x의 작업 탭처럼). 이름 바꾸기는 메뉴 안에서
  els.proj = h('button.proj-btn', { 'aria-haspopup': 'menu', onclick: async () => { await loadRecent(); const r = els.proj.getBoundingClientRect(), it = recentItems(9);
    showMenu([{ label: '이 작업 이름 바꾸기…', run: () => run('file.renameProject') }, cmdItem(cmd('file.projects')), cmdItem(cmd('file.new')), '-', ...(it.length ? it : [{ head: '최근 작업' }, { label: '아직 다른 작업이 없어요', disabled: true }])], r.left, r.bottom + 2, els.proj); } });
  els.pal = h('button.top-chip.pal-chip', { onclick: () => run('view.palette') }, icon('search'), h('span.grow', null, '명령 찾기'), els.palKbd = h('kbd'));
  els.send = h('button.top-chip', { 'aria-haspopup': 'menu', title: '다른 작업실로 보내기 (그림판 → 컷·영상, 컷 → 영상). 파일로 만드는 것은 오른쪽의 내보내기예요.', 'aria-label': '다른 작업실로 보내기', onclick: () => sendMenu() }, h('span', null, '보내기'), icon('chev', 12));
  els.out = h('button.top-chip.primary', { onclick: () => exportNow() }, '내보내기');
  els.gear = h('button.icon-btn.top-gear', { 'aria-label': '설정', onclick: () => run('app.settings') }, icon('gear'));
  // 작업실 단추 묶음은 늘 창 한가운데에: 왼쪽(메뉴)·오른쪽(단추)을 같은 너비의 두 칸으로 묶어요 (한쪽이 너무 길 때만 밀려요)
  const top = h('header.top', null,
    h('div.top-side', null, h('div.brand', { title: APP_NAME + ' ' + VERSION }, h('span.brand-mark', { 'aria-hidden': 'true' })), els.menubar, els.proj, h('span.grow')),
    els.switch, h('div.top-side.end', null, h('span.grow'), els.pal, els.send, els.out, els.gear, ...winButtons()));
  // 설치판: 윈도우 제목 줄이 없어서 이 위 막대가 대신해요. 빈 곳을 끌면 창이 옮겨지고, 두 번 누르면 최대화·되돌리기
  els.fit = topFit(top);
  if (winApi()) { top.dataset.tauriDragRegion = ''; top.querySelectorAll('.grow, .brand, .top-side').forEach(x => { x.dataset.tauriDragRegion = ''; }); }
  els.work = h('div.work');
  els.center = h('main.center');
  els.status = h('footer.status');
  app.append(top, h('div.body', null, els.work), els.status);
  document.body.append(app);
}
// 창 단추 (설치판에서만): 최소화 · 최대화/되돌리기 · 닫기
const winApi = () => { const T = window.__TAURI__; return T && T.window && T.window.getCurrentWindow ? T.window.getCurrentWindow() : null; };
function winButtons() {
  const w = winApi(); if (!w) return [];
  const max = h('button.win-btn', { 'aria-label': '최대화', title: '최대화', onclick: () => w.toggleMaximize() }, winIcon('max'));
  const sync = async () => { let on = false; try { on = await w.isMaximized(); } catch (_) { /* 모르면 그대로 */ } max.replaceChildren(winIcon(on ? 'restore' : 'max')); max.title = max.ariaLabel = on ? '이전 크기로' : '최대화'; };
  sync(); try { w.onResized(sync); } catch (_) { /* 크기 알림을 못 받아도 단추는 돼요 */ }
  return [h('span.win-gap'), h('button.win-btn', { 'aria-label': '최소화', title: '최소화', onclick: () => w.minimize() }, winIcon('min')), max, h('button.win-btn.win-close', { 'aria-label': '닫기', title: '닫기', onclick: () => w.close() }, winIcon('close'))];
}
function winIcon(k) {
  const d = { min: 'M1 5.5h9', max: 'M1.5 1.5h8v8h-8z', restore: 'M3.5 1.5h6v6 M1.5 3.5h6v6h-6z', close: 'M1.5 1.5l8 8 M9.5 1.5l-8 8' }[k], NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 11 11'); s.setAttribute('width', '11'); s.setAttribute('height', '11'); p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1'); s.append(p); return s;
}
function renderMenubar() {
  els.menubar.replaceChildren(...menusFor(roomOf().id).map((name, i, all) => {
    const own = i >= 3 && i < all.length - 1;   // 가운데 두 개는 작업실 메뉴 (금색 글자)
    const b = h('button.mb-item' + (own ? '.own' : ''), { 'aria-haspopup': 'menu', onclick: () => (b.classList.contains('on') ? closeMenu() : openMenu(b, name)), onpointerenter: () => { if (document.querySelector('.mb-item.on') && !b.classList.contains('on')) openMenu(b, name); } }, name);   // 열린 메뉴 이름을 다시 누르면 닫혀요
    return b;
  }));
}
// 보내기: 지금 작업실에서 다른 작업실로 (이미지 → 컷·영상, 컷 → 영상·이미지)
const SEND = { image: ['canvas.toCut', 'video.sendImage'], cut: ['video.sendCut', 'ai.cutEdit'], video: [], batch: [], character: [] };
function sendMenu() {
  const list = (SEND[roomOf().id] || []).map(id => cmd(id)).filter(Boolean), r = els.send.getBoundingClientRect();
  showMenu(list.length ? list.map(cmdItem) : [{ label: '이 작업실에서는 보낼 곳이 없어요', disabled: true }], r.left, r.bottom + 2, els.send);
}
// 내보내기: 작업실마다 대표 내보내기 창
const OUT = { image: 'file.exportDlg', cut: 'cut.exportDlg', video: 'video.export', batch: 'batch.run', character: null };
const outCmd = () => { const id = OUT[roomOf().id]; return id ? cmd(id) : null; };
function exportNow() { const c = outCmd(); if (c && canRun(c)) run(c.id); else toast('지금은 내보낼 것이 없어요.'); }
const LAST = new Set(['packs']);
const FIRST = { '컷': ['page', undefined, 'split', 'bubble'] };
const JOIN = new Set(['naiinfo', 'rig', 'gemini', 'canvas', 'bin', 'r2', 'import']);   // 작은 메뉴(▸) 하나뿐인 묶음끼리는 줄을 긋지 않아요 (AI 메뉴가 720px 화면에 들어가게. 파일 메뉴의 그림판·보관함 관리, R2·백업도 한 덩어리로)   // 메뉴마다 먼저 보일 묶음 (컷: 페이지·컷 나누기·말풍선을 위에. 화면·AI는 그 아래)
// 메뉴 줄 만들기: 같은 묶음(group)은 처음 나온 자리에 모아요 (여러 작업이 차례로 명령을 넣어도 묶음이 흩어지지 않게).
// 같은 c.sub 이름의 명령은 옆으로 펼치는 작은 메뉴 하나에 모아요 (처음 나온 자리에, 묶음이 바뀌면 줄을 그어요)
function menuRows(list) {
  const pri = FIRST[(list[0] || {}).menu] || [], gi = new Map(); list.forEach(c => { if (!gi.has(c.group)) gi.set(c.group, pri.includes(c.group) ? pri.indexOf(c.group) - 100 : gi.size + (LAST.has(c.group) ? 1000 : 0)); });   // AI 팩 관리는 맨 아래로
  const items = []; let g;
  list.map((c, i) => [c, i]).sort((a, b) => gi.get(a[0].group) - gi.get(b[0].group) || a[1] - b[1]).forEach(([c]) => {
    const cs = subOf(c), sub = cs && items.find(x => x.subOf === cs);
    if (sub) { if (sub.g !== c.group) sub.sub.push('-'); sub.g = c.group; sub.sub.push(cmdItem(c)); return; }
    if (items.length && c.group !== g && !(JOIN.has(c.group) && JOIN.has(g))) items.push('-'); g = c.group; items.push(cs ? { label: cs, subOf: cs, g: c.group, sub: [cmdItem(c)] } : cmdItem(c)); if (c.id === 'file.nextProject' && cs) items[items.length - 1].sub.push(...recentItems(5).slice(1).flatMap((x, i) => (i ? [x] : ['-', x]))); });   // 최근 작업은 '최근 작업 ▸' 안에 (작업이 많아도 파일 메뉴가 길어지지 않게)
  return items;
}
// 지금 작업실 것과 어디서나 쓰는 것을 보여 주고, 다른 작업실에서만 하는 명령(여기서는 꺼진 것)은 끝의 '○○ 작업실에서 ▸'로 접어요 (8.x처럼 메뉴가 작업실에 맞게 짧아요)
function openMenu(b, name) {
  const room = roomOf().id, items = menuRows(cmds().filter(c => menuOf(c, room) === name && !awayRoom(c)));   // 다른 작업실의 명령은 보이지 않아요
  const rc = b.getBoundingClientRect();
  showMenu(items.length ? items : [{ label: '여기서 할 수 있는 일이 없어요', disabled: true }], rc.left, rc.bottom + 2, b);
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
  const cur = roomOf().id;
  if (settings.get('room') !== cur) { settings.set('room', cur); return; }   // 실험실을 끄면 캐릭터 작업실에서 이미지 작업실로
  document.body.dataset.room = cur;
  document.body.toggleAttribute('data-nostatus', settings.get('statusBar') === false);
  // 작업실 바꾸기: 고른 칸 바탕(.sw-pill)이 미끄러져 가요. 화면 전체는 움직이지 않아요
  // 칸 바탕은 한 번 만든 것을 계속 써요 (다시 만들면 폭 0에서 자라나서, 작업실을 바꿀 때마다 미끄러지지 않고 새로 생겨나 보여요)
  const rooms = shownRooms(), rk = rooms.map(r => r.id + ':' + fmtKeys(keysOf('room.' + r.id))).join('|');
  let pill = els.switch.querySelector('.sw-pill');
  if (!pill || els.switch.rk !== rk) {
    els.switch.rk = rk; const had = !!pill; pill = pill || h('span.sw-pill', { 'aria-hidden': 'true' });
    if (!had) pill.style.transition = 'none';   // 처음에는 움직임 없이 제자리에
    els.switch.replaceChildren(pill, ...rooms.map(r => h('button.switch-item', { role: 'tab', 'data-room': r.id, title: `${r.title} 작업실 (${fmtKeys(keysOf('room.' + r.id))})`, onclick: () => settings.set('room', r.id) }, r.title)));
  }
  for (const b of els.switch.querySelectorAll('.switch-item')) { const on = b.dataset.room === cur; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
  const place = () => { const on = els.switch.querySelector('.switch-item.on'); if (!on) return; pill.style.width = on.offsetWidth + 'px'; pill.style.transform = `translateX(${on.offsetLeft}px)`; if (pill.style.transition) requestAnimationFrame(() => { pill.style.transition = ''; }); };
  if (pill.style.transition) requestAnimationFrame(place); else place();
  renderMenubar();
  // 위쪽 단추의 키 안내도 내가 바꾼 키로
  const pk = fmtKeys(keysOf('view.palette')), sk = fmtKeys(keysOf('app.settings'));
  els.pal.title = pk ? `명령 찾기 (${pk})` : '명령 찾기'; els.palKbd.textContent = pk.replace(/ \+ /g, ' '); els.palKbd.hidden = !pk;
  els.gear.title = sk ? `설정 (${sk})` : '설정';
  const oc = outCmd(); els.out.title = oc ? oc.title : '내보내기'; els.out.disabled = !oc; els.out.textContent = cur === 'batch' ? '일괄 처리 시작' : '내보내기';   // 일괄 처리 작업실에서는 하는 일 그대로 (검수 60번)
  els.send.hidden = !(SEND[cur] || []).some(id => cmd(id));
  els.fit();
}

function renderStatus() {
  const r = roomOf();
  const parts = (r.status ? r.status() : []).map(t => h('span.st-cell', null, t));
  const zoom = r.zoomText && r.zoomText();
  els.status.replaceChildren(...[
    settings.get('hints') ? (t => h('span.st-hint', { title: t }, t))(r.hint ? r.hint() : '') : h('span.grow'),   // 길면 끝을 …로 줄이고, 마우스를 올리면 다 보여요
    ...parts,
    zoom && h('button.st-cell.st-btn', { title: '화면에 맞추기', onclick: () => (r.fit ? r.fit() : run('view.fit')) }, zoom),
    jobChip(),   // 도는 AI 일 (어느 작업실에서든)
    holdChip(),   // 그 밖에 되돌리기를 쉬게 하는 일 (백업 등)
    h('span.st-cell.st-save' + (state.saved ? '' : '.dirty'), { title: '작업은 고칠 때마다 앱 안에 알아서 저장돼요. 그림 파일로 남기는 저장·내보내기와는 따로예요.' }, state.saved ? '작업 저장됨' : state.saveErr ? '작업 저장 못 함' : '작업 저장하는 중'),
  ].filter(Boolean));
}

// 되돌리기를 쉬게 하는 일 가운데 AI 작업 칸에 안 보이는 것(작업 줄 밖의 일)이 있으면 '되돌리기 쉬는 중'으로 보여 줘요. 왜 되돌리기가 안 되는지 알 수 있게
function holdChip() {
  // 이름 없이 잡은 것은 AI 일이 도는 동안에는 따로 보이지 않아요 (AI 중간 장면처럼 일이 스스로 한 번 더 잡은 것이라 칸이 두 번 보이지 않게)
  const runT = new Set(jobs.filter(j => j.state === 'run').map(j => j.title)), rest = heldWhat().filter(l => !runT.has(l) && (l || !runT.size)); if (!rest.length) return null;
  const names = [...new Set(rest.filter(Boolean))];
  return h('span.st-cell.st-hold', { title: `${names.length ? names.join(', ') + ' 일이' : '오래 걸리는 일이'} 도는 동안은 되돌리기와 작업 바꾸기를 쉬어요. 끝나면 저절로 다시 돼요.` }, names[0] ? `${names[0]} 중` : '되돌리기 쉬는 중');
}

function refresh() {
  els.proj.replaceChildren(h('span.proj-name', null, state.project.name), icon('chev', 12)); els.proj.title = `작업: ${state.project.name} (누르면 최근 작업·작업 목록, 바로 전 작업 ${fmtKeys(keysOf('file.nextProject'))})`;
  document.title = state.project.name + ' - ' + APP_NAME; els.fit();   // 작업 이름이 바뀌었을 때만 다시 재요
  if (live && live.update) live.update();
  updatePanels(); renderStatus();
}

// ---------- 창들 ----------
// 밝기: 어둡게 / 밝게 / 컴퓨터 설정 따르기
function applyTheme() { const t = settings.get('theme'); document.documentElement.dataset.theme = t === 'light' || (t === 'system' && matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark'; }
// 움직임: 설정에서 끄거나 컴퓨터의 '움직임 줄이기'가 켜져 있으면 화면 꾸밈 움직임을 쓰지 않아요
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function applyMotion() { document.documentElement.toggleAttribute('data-calm', settings.get('motion') === false || calm.matches); }
// 글씨 크기: 메뉴·창·패널의 글씨를 1배·1.15배·1.3배로 (검수 75). 그림판·영상 화면의 크기는 그대로예요
const FONT_SCALES = [['1', '보통', '처음 크기예요.'], ['1.15', '크게', '메뉴·창·패널의 글씨를 조금 키워요.'], ['1.3', '아주 크게', '글씨를 더 키워요. 좁은 화면에서는 긴 이름이 잘려 보일 수 있어요.']];
function applyFont() { const v = String(settings.get('fontScale') || 1), fs = FONT_SCALES.some(([k]) => k === v) ? v : '1', r = document.documentElement; r.style.setProperty('--fs', fs); r.dataset.fs = fs; r.toggleAttribute('data-names', !!settings.get('toolNames')); if (els.fit) els.fit(); }   // data-fs = 좁은 창의 위쪽 줄용, data-names = 도구 단추에 이름도 보이기
// 사용법: 처음 쓰는 사람이 어디서 무엇을 하는지 한눈에 보게. 위쪽 찾기 칸으로 줄을 거르고, 차례 단추로 그 칸으로 바로 가요.
// 단축키는 내가 바꾼 키로 보여요 (K). 헷갈리기 쉬운 키는 '알아 두면 좋은 키'에 모아요
// 뺀 기능과 꺼 둔 실험실의 장은 사용법에도 안 보여요
const HELP_IF = { '캐릭터 작업실': () => labOn('character'), '흰칠 모델 직접 가르치기': () => !dropped('ai.czLearn'), 'Training Studio (학습 데이터 만들기)': () => !dropped('char.train') };
// 사용법 맨 앞 '이번 판에 새로 생긴 것' (검수 65): [이름, 짧은 설명, 여는 명령(없으면 null), 자세한 줄 '장|줄 이름']. 줄의 '열기'로 그 기능을, '자세히'로 아래 자세한 설명을 봐요
const NEW_SEC = '이번 판에 새로 생긴 것';
const NEWS = [
  ['용량 맞추기', "그림을 저장하거나 내보낼 때 'N MB 이하'로 맞춰요. 카톡·X처럼 올리는 곳에 용량 한도가 있을 때 써요.", 'file.saveCfg', '그림판 저장|용량 맞추기'],
  ['R2에 올릴 그림 준비', 'R2에 올릴 때 한 번에 WebP로 바꾸고 긴 쪽을 줄여서 가볍게 올려요.', 'r2.deploy', '보관함|R2에 올릴 그림 준비'],
  ['일괄 처리 보정·워터마크', '여러 장에 같은 색 보정과 워터마크(글자·로고)를 한꺼번에 얹고, 용량도 맞춰 저장해요.', 'room.batch', '일괄 처리 작업실|워터마크'],
  ['대사 한꺼번에 넣기', '대본을 붙여 넣으면 말하는 사람·컷마다 말풍선이 한 번에 생겨요.', 'cut.script', '컷 작업실|대사 한꺼번에 넣기'],
  ['언어마다 대사', '번역해도 원문은 그대로 남고, 언어마다 폴더를 나눠 한꺼번에 내보내요.', 'cut.exportLangs', '컷 작업실|언어마다 대사 (번역해도 원문은 그대로)'],
  ['고른 곳 다듬기', '고른 곳을 px로 넓히고·좁히고·번지게 하고, 이름 붙여 저장하고, 둘레에 테두리 선을 그어요.', null, '이미지 작업실|고른 곳 다듬기'],
  ['같은 그림 알림', '보관함에 똑같은 그림이 있으면 한 번만 물어서 같은 그림이 두 번 들어가지 않아요.', null, '보관함|같은 그림 알림'],
  ['MV 꾸미기 모음', '영상에 얹을 연출·꾸밈·카메라·효과를 한 창에서 움직이는 미리 보기로 보며 고르고 즐겨찾기에 모아요.', 'video.mvDeck', '영상 작업실|MV 꾸미기 모음'],
  ['자동 자막 (받아쓰기)', '넣은 소리의 말을 낱말마다 시각을 붙여 받아 적고, 말하는 때에 맞춰 자막으로 넣어요.', 'video.autoCap', '영상 작업실|자동 자막'],
  ['제미나이 모델 고르기', '모델마다 대략의 값을 보고 골라요. 말로 그림 고치기의 처음 모델은 나노 바나나 3이에요.', null, 'NAI 정보·제미나이|모델 고르기'],
  ['내 흰칠 모델', '내 모델 파일을 여러 개 한 번에 넣고, 다시 켜도 그대로 남아요.', 'ai.packs', 'AI 도구|내 흰칠 모델'],
  ['제미나이 키 보관', '설치판은 제미나이 키를 PC의 보안 저장소에 넣어 두고 설정·백업에는 남기지 않아요.', null, 'NAI 정보·제미나이|제미나이 키 보관'],
  ['알림과 창', "창이 떠 있으면 알림이 창의 단추를 가리지 않는 곳에 떠요. 단추 달린 알림은 마우스를 올려 두거나 창이 떠 있는 동안 기다려요. 키보드로는 명령 찾기의 '방금 뜬 알림의 단추로 가기'로 가요.", null, null],
];
function helpSections() {
  const K = id => fmtKeys(keysOf(id)) || '단축키 없음', app = isApp(), redoY = fmtKeys(keysOf('edit.redoY')), redo = [fmtKeys(keysOf('edit.redo')), redoY].filter(Boolean).join('·') || '단축키 없음';   // 다른 키(Ctrl+Y)를 비웠으면 빼고 보여요
  return [
    [NEW_SEC, NEWS.map(([a, b]) => [a, b])],
    ['알아 두면 좋은 키', [
      ['자동 흰칠', `${K('ai.censor')}. 컷 작업실에서는 고른 컷을, 고른 컷이 없으면 이 페이지의 컷을 모두 가려요(${K('cut.censor')}). HTML판에서 Ctrl+Shift+W는 브라우저 창 전체를 닫아서 바꿨어요.`],
      ['작업 바꾸기', app ? `${K('file.nextProject')}. HTML판에서는 브라우저가 Ctrl+Tab을 먼저 가져가서 Ctrl + \`(숫자 1 왼쪽 글쇠)를 써요.` : `${K('file.nextProject')} (숫자 1 왼쪽 글쇠, Tab 바로 위). 브라우저가 Ctrl+Tab을 먼저 가져가서(브라우저 탭 넘기기) 바꿨어요. 설치판은 Ctrl+Tab이에요.`],
      ['명령 찾기', `${K('view.palette')}. 영상 나누기는 ${K('video.split')}예요.`],
      ['영상 내보내기', `${K('video.export')} (Ctrl+M도 돼요).`],
      ['다시 하기', `${K('edit.redo')}.${redoY ? ` ${redoY}도 돼요.` : ''}`],
      ['자유 변형', `옮기기 도구(V)의 손잡이로 바로 크기를 바꾸고 돌려요. 뒤틀기는 ${K('layer.liquify')}예요.`],
      ['앞뒤 그림판', 'PageUp·PageDown.' + (app ? ' 설치판은 Ctrl+PageUp·PageDown도 되고, 그림판이 여럿이면 이미지 작업실의 Ctrl+Tab도 그림판을 넘겨요.' : '')],
      ['붓 크기', '[ ]. 이미지 작업실의 붓, 컷 작업실의 펜·가리기 붓, 일괄 처리의 흰칠 확인 창, 뒤틀기 창에서 같아요.'],
      ['레이어 복제', `이미지 작업실은 ${K('layer.dup')}예요. Ctrl + D는 고르기 풀기예요. 컷·영상 작업실의 Ctrl + D는 요소·장면 복제 그대로예요.`],
      ['모두 고르기', `이미지 작업실의 ${K('sel.all')}는 그림판 전체를 고르는 곳(점선)으로 골라요. 컷 작업실은 요소를 모두 골라요.`],
      ['HTML판에서 못 쓰는 키', 'Ctrl+W(탭 닫기), Ctrl+Shift+W(창 닫기), Ctrl+Tab·Ctrl+PageUp·PageDown(탭 넘기기), Ctrl+T·Ctrl+N(새 탭·창)은 브라우저가 먼저 가져가요. 단축키 창에서도 이런 키는 고를 수 없어요(설치판은 돼요).']]],
    ['시작하기', [
      ['그림 넣기', '그림이나 폴더를 창에 끌어다 놓거나, 파일 메뉴의 그림 열기·폴더째 넣기를 써요. 넣은 그림은 왼쪽 보관함에 이름의 숫자 차례(1, 2, 10)로 모여요.'],
      ['작업실', '위쪽 단추나 Alt+숫자로 ' + shownRooms().map(r => `${r.title}(${ROOM_KEY[r.id]})`).join(', ') + ' 작업실을 오가요.'],
      ['명령 찾기', `${K('view.palette')}를 누르고 하고 싶은 일을 적으면 어느 메뉴에 있든 바로 찾아요.`],
      ['메뉴', `메뉴는 지금 작업실에 맞게 바뀌어요. ▸가 붙은 줄은 옆으로 펼치는 작은 메뉴예요(마우스를 올리거나 →로 열고, ←나 Esc로 닫아요). 다른 작업실에서만 하는 명령은 메뉴 맨 아래 '○○ 작업실에서 ▸'에 꺼진 채 있어요(그 작업실로 가서 써요. 그 키도 그 작업실에서만 들어요). 메뉴는 메뉴 줄 바로 아래에 열리고, 길면 그 안에서 굴려요. 파일 메뉴의 R2 일, 그림판 관리(새 빈 그림판·복제·닫기), 보관함 관리(찾기·새 폴더·폴더째 저장·NAI 정보 지우기·차례·안 쓰는 그림 정리), 최근 작업(바로 전 작업으로)은 'R2 ▸'·'그림판 관리 ▸'·'보관함 관리 ▸'·'최근 작업 ▸' 작은 메뉴에 모여 있어요. 흐리게 꺼진 줄에 마우스를 올리면(명령 찾기에서는 골라 Enter를 누르면) 먼저 할 일을 알려 줘요. 모든 명령은 명령 찾기(${K('view.palette')})에도 있어요.`],
      ['저장', `작업은 저절로 저장돼요. 이미지 작업실에서 고친 그림은 ${K('file.saveChanged')}로 고른 폴더에 그림 파일로 저장해요(아래 그림판 저장). 작업을 파일로 따로 남기거나 다른 컴퓨터로 옮기려면 파일 메뉴의 이 작업 백업을 써요.`],
      ['단축키', '이 창 아래의 단축키 보기(도움말 메뉴의 단축키 보기·바꾸기)에서 작업실마다 묶어 보고 바꿔요. 같은 키라도 작업실이 다르면 따로 쓰고, 지금 작업실 것이 먼저예요. 한글 자판으로 둔 채 눌러도 단축키가 들어요(글자 칸에 적는 동안은 빼고요).'],
      ['HTML판과 설치판', app ? '지금은 설치판이에요. 브라우저가 가져가는 키가 없어서 Ctrl+Tab으로 작업을 바꿔요.' : `지금은 HTML판이에요. 브라우저가 Ctrl+W·Ctrl+Tab 같은 키를 먼저 가져가서 작업 바꾸기는 ${K('file.nextProject')}, 자동 흰칠은 ${K('ai.censor')}예요. 설치판은 작업 바꾸기가 Ctrl+Tab이에요.`]]],
    ['작업', [
      ['새 작업', `${K('file.new')}. 이름, 시작할 작업실, 컷이면 페이지 크기(웹툰, 만화, A4, 정사각, 직접)를 한 번에 정해요. 그 창에 그림·폴더·ZIP을 끌어 놓으면 바로 시작해요. 지금 작업이 비어 있으면 새로 만들지 않고 그 자리를 써요.`],
      ['작업 바꾸기', `작업 이름 옆 단추나 파일 메뉴의 최근 작업에서 골라요. ${K('file.nextProject')}로 바로 전 작업으로 가고, Ctrl을 누른 채 한 번 더 누르면 더 앞의 작업으로 가요(Shift와 함께면 거꾸로). 최근에 오간 작업 셋은 되돌리기 기록이 이어져요. 지금 작업을 저장하지 못하는 때(저장 공간이 꽉 참 등)에는 내용을 잃지 않게 바꾸지 않아요.`],
      ['일이 도는 동안 바꾸기', `AI 일이나 내보내기처럼 하던 일이 도는 동안 다른 작업으로 바꾸려 하면(작업 목록·최근 작업·${K('file.nextProject')}·새 작업·백업 들여오기) '기다리기 / 멈추고 바꾸기'를 물어요. 기다리면 끝났을 때 알려 드려요. 멈추고 바꾸기는 작업 바꾸기를 막는 일만 멈춰요. AI 영상·더빙·AI 팩 받기는 그대로 계속되고, AI 영상은 시작한 작업에 들어가요.`],
      ['작업실마다 되돌리기', `컷·영상 작업실의 ${K('edit.undo')}는 그 작업실에서 한 일만 되돌려요. 이미지 작업실 그림판에서 한 일(자동 흰칠 등)은 몰래 되돌아가지 않고, 어디서 되돌리는지 알려 줘요. 캐릭터·일괄 처리 작업실과 그림판이 없는 이미지 작업실도 다른 작업실 일은 되돌리지 않아요. 다른 작업실을 오가거나 거기서 되돌려도 이 작업실의 다시 하기(${redo})는 그대로 남아요.`],
      ['작업 목록', `${K('file.projects')}. 미리 보기, 담긴 것(그림·페이지·장면), 고친 때, 크기를 보고 이름 바꾸기·복제·백업·지우기를 해요. 복제는 번역판·수정판을 만들 때 써요(그림 파일은 함께 써요).`],
      ['백업', '파일 메뉴의 이 작업 백업·모든 작업 백업으로 ZIP 하나에 그림까지 담아요. 모든 작업 백업에는 설정, 이미지 코드 표, 내 꾸밈, 내 흰칠 모델도 들어가서 새 PC로 옮길 때 함께 되살려요. 제미나이 키와 R2 열쇠는 넣지 않아요. 백업 들여오기에서 같은 작업이 이미 있으면 사본으로, 덮어쓰기, 건너뛰기 중에 골라요. 아주 큰 백업(4GB 넘게)도 돼요.'],
      ['자동 백업', '파일 메뉴의 자동 백업 설정…(또는 설정 › 백업)에서 폴더를 한 번 고르면, 하루 한 번 바뀐 작업만 그 폴더에 저절로 백업해요. 작업마다 최근 몇 개만 남기고 옛것은 지워요. 되살릴 때는 백업 들여오기에서 그 ZIP을 골라요. 설정, 이미지 코드 표, 내 꾸밈, 내 흰칠 모델도 \'포테 설정\'과 \'포테 내 흰칠 모델\' ZIP으로 함께 남아요. 제미나이 키와 R2 열쇠는 넣지 않아서 새 PC에서 다시 적어요. 다른 드라이브나 클라우드 폴더를 고르면 PC가 고장 나도 되찾을 수 있어요.'],
      ['파일 끌어 놓기', 'ZIP을 창이나 보관함에 놓으면 풀어서 ZIP 이름 폴더로 넣어요. 윈도우·알집·반디집으로 묶은 ZIP의 한글 폴더 이름도 그대로예요. 백업 ZIP은 들여와요.']]],
    ['보기', [
      ['자리 접기', '보기 메뉴의 왼쪽·오른쪽·아래 자리 접기, 또는 경계를 두 번 눌러요. 탭 이름만 가장자리에 남고, 누르면 그 패널로 펼쳐져요. 작업실마다 따로 기억해요.'],
      ['그림만 크게', `${K('view.focus')}로 패널을 모두 숨기고, 한 번 더 누르면 돌아와요. 전체 화면(${K('view.full')})과 함께 쓰면 그림 칸이 가장 넓어요. 아래 상태 줄도 보기 메뉴에서 끌 수 있어요.`],
      ['확대·축소', `${K('view.in')}·${K('view.out')}로 그림판을 키우고 줄여요. + 글쇠처럼 Shift를 함께 누르거나 숫자판의 +·-를 눌러도 돼요(브라우저 화면이 커지지 않아요). ${K('view.fit')}은 화면에 맞추기, ${K('view.100')}은 실제 크기예요. 컷 작업실도 같고, 영상 작업실의 시간 막대는 -·+예요.`]]],
    ['보관함', [
      ['놓기', '두 번 누르거나 Enter를 누르면 지금 작업실에 놓여요. 이미지 작업실은 레이어로, 컷 작업실은 컷으로(고른 컷이 있으면 그 컷에, 여러 장이면 빈 컷부터), 영상 작업실은 고른 장면 바로 뒤에(고른 장면이 없으면 재생 막대에 가까운 장면 경계에, 처음 자리면 맨 끝에) 들어가요. 우클릭 메뉴도 작업실에 맞게 바뀌어요. 컷 작업실에서 한 번 눌러 바로 놓으려면 설정 > 화면에서 바꿔요.'],
      ['여러 장 고르기', 'Ctrl이나 Shift를 누르고 누르면 여러 장이 골라지고, 고른 차례대로 번호가 붙어요. 세로로 자동 배치와 장면 넣기가 이 번호 차례를 따라요. Esc나 아래쪽 풀기로 풀어요.'],
      ['키', '보관함을 누른 뒤에는 화살표로 옮겨 다니고, Delete는 보관함 그림만 빼요(Shift·Ctrl과 함께 눌러도 레이어·컷·장면은 그대로). F2 이름 바꾸기, Ctrl+A 모두 고르기.'],
      ['찾기와 거르기', `${K('bin.find')}(어느 작업실에서든)나 보관함 위쪽 찾기 칸에 적으면 그림 이름·폴더 이름·그림에 든 NAI 프롬프트에서 찾아요. 여러 낱말을 적으면 모두 들어간 그림만, 태그처럼 찾으려면 쉼표로 나눠요(blue eyes, smile). 밑줄은 띄어쓰기로 봐요. ↓나 Enter는 찾은 첫 그림으로 가고, Esc는 적은 말을 지워요. 옆의 거르기(깔때기) 단추로 NAI 정보 있는 그림·사용 중인 그림·안 쓰는 그림·새로 온 그림(NEW)만 봐요. 찾는 동안 Ctrl+A와 '모두 고르기'는 보이는 그림만 골라요. 예전에 넣은 그림의 프롬프트는 쉬는 틈에 읽어요.`],
      ['표시', '사용 중은 그림판·컷·장면에서 쓰는 그림, 투명은 배경이 투명한 그림이에요. 미리 보기 오른쪽 위의 주황 점은 NAI 정보(프롬프트)가 든 그림이에요.'],
      ['빼기', `쓰는 그림을 빼면 쓰는 곳을 모두 세어서, 보관함에서만 뺄지 쓰는 곳에서도 지울지 물어요(그림판 레이어, 컷, 스티커, 영상 장면과 묶은 움직임 장면의 장, 장면 위에 얹은 그림, 움직임 장면의 원본, 일괄 처리 '내 방법'). 움직임 장면에서는 그 장만 빠져요. 쓰는 곳에서도 지웠으면 어느 작업실에서든 ${K('edit.undo')} 한 번에 그림판·컷·장면까지 모두 돌아와요. 그 뒤에 그 그림판·컷·영상을 또 고쳤으면 무엇을 먼저 되돌릴지 알려 줘요(한 곳만 돌아오지 않게).`],
      ['NAI 정보', "PNG 글자 칸뿐 아니라 투명도 끝 비트에만 숨은 정보(다른 프로그램을 거친 NAI 그림)도 알아보고 점으로 표시해요. NAI 그림에서 만든 조각·고침 그림도 같아요. 예전에 넣은 그림은 작업을 열면 뒤에서 다시 살펴요. 우클릭이나 파일 → '보관함 관리 ▸'의 'NAI 정보 지우기'는 보관함의 파일에서 지워서 되돌리기로 돌아오지 않고, 찾기에 쓰려고 적어 둔 프롬프트도 같이 지워요(복제한 작업 것까지)."],
      ['저장할 때 NAI 정보', "폴더째 저장의 '지우고 저장', 일괄 처리, 그림판 내보내기는 처음엔 지우기예요. 점 표시와 상관없이 그림마다 다시 살펴 글자 칸과 투명도에 숨은 프롬프트를 모두 지우고, 숨은 정보가 없는 그림은 원래 파일 그대로 나가요. JPG 사진은 위치·기기 정보도 지우고 사진 방향만 남겨요. 컷 페이지·영상·캐릭터 움직임으로 내보낼 때와 제미나이로 보내는 그림에서도 숨은 정보를 지워요. 백업 ZIP은 원래 파일 그대로 담아요. R2로 올릴 때도 처음엔 지우기예요. 예전에 올린 그림은 파일 → 'R2 ▸'의 'R2에서 프롬프트가 남은 그림 찾기…'로 폴더째 살펴보고 그 자리에서 지울 수 있어요."],
      ['차례와 정리', '위쪽 차례 단추로 이름 차례·넣은 차례·큰 그림부터 바꿔요. 보관함에서 뺀 그림의 파일은 되돌리기가 끝난 뒤(다음에 켤 때) 저장 공간에서 지워져요.'],
      ["같은 그림 알림", "보관함에 그림을 넣을 때(파일 고르기, 끌어 놓기, 폴더, ZIP, R2에서 가져오기) 이미 보관함에 있는 그림과 내용이 똑같은 파일이 있으면 '이미 보관함에 있는 그림 N장이 있어요'라고 한 번만 물어요. 파일 이름이 달라도 내용이 같으면 알아봐요. '건너뛰기'(기본, Enter)를 누르면 그 그림은 넣지 않고 보관함에 있던 그림을 골라 반짝여 보여 줘요. 하나 더 두고 싶으면 '그래도 넣기'를 눌러요. 이미지 작업실에서 그림을 열거나 컷·영상 작업실에 놓을 때는 묻지 않고, 이름까지 같은 그림이 보관함에 있으면 그 그림을 그대로 써요. 알림의 '그래도 새로 넣기'로 따로 넣을 수도 있어요."],
      ["R2에 올릴 그림 준비", "파일 메뉴의 'R2 ▸'에 있는 'R2로 배포…'와 '이미지 코드 폴더 정리'의 ③ R2에 올리기에서 '올릴 그림 형식'을 WebP로 고르면 올릴 때 한 번에 WebP로 바꿔요(화질은 처음 90). WebP로 바꾸면 오히려 커지는 그림(작은 그림·색이 적은 PNG)은 원래 형식 그대로 올리고 줄에 적어 둬요. '긴 쪽 줄이기'로 2048·1536·1024를 고르면 그보다 큰 그림만 비율을 지켜 줄이고, 줄인 뒤 크기를 줄에 적어요. 프롬프트 지우기는 'NAI 정보' 설정을 따라요. 투명한 곳은 그대로이고, 움직이는 그림(GIF·움직이는 WebP)은 바꾸지 않고 그대로 올려요. 이미 작은 WebP도 그대로 둬요. 일괄 처리에서 용량을 맞춘 그림은 다시 굽지 않고 맞춘 그대로 올려요. '무엇이 올라가는지 보기'에서 올릴 그림 크기가 얼마나 줄지 어림해 보여 주고, 다 올린 뒤에는 실제로 올린 크기를 보여 줘요. 고른 값은 다음에도 그대로예요."],
      ["WebP로 바꿀 때 이름", "R2로 배포에서는 이름의 확장자도 바뀌어요(01.png → 01.webp). '확장자 없이 올리기'를 켜면 01처럼 올라가요. 바꾸면 이름이 같아지는 그림(01.png와 01.webp)은 원래 이름인 쪽을 올리고 다른 쪽은 보류해요. 이미지 코드 폴더 정리에서는 주소·번호·프롬프트가 그대로이고 그림 형식만 바뀌어요. 작품의 확장자가 .png처럼 다른 형식이면 WebP로 바꾸지 않아요. 확장자가 섞였다는 알림의 'WebP로 맞추기'를 누르면 맞춰 줘요."],
      ["아주 긴 그림과 WebP", "긴 쪽이 좁은 쪽의 3배가 넘는 아주 긴 그림(세로 웹툰 등)은 '긴 쪽 줄이기'를 좁은 쪽(폭)에 맞춰요. 폭이 고른 크기보다 작으면 줄이지 않아서 웹툰이 가는 막대가 되지 않아요. WebP는 긴 쪽이 16383px까지라, 그보다 긴 그림은 WebP로 바꾸지 않고 원래 형식 그대로 올려요. 줄에 그렇게 적어 둬요. 고친 그림판이 그보다 길면 올리지 않고 까닭을 알려요."],
      ["준비 값을 바꾼 뒤 다시 올리기", "R2로 배포의 '바뀐 것만 다시 배포'는 WebP 화질·긴 쪽 줄이기·NAI 정보 선택이 바뀌면 그 그림을 다시 올려요. 이미지 코드 폴더 정리에서는 이미 올린 그림을 R2에서 받아 바꾸지 않아서, 준비 값을 바꿔도 이미 올린 그림은 그대로예요('이미 올라가 있어요'로 건너뛰고 알려 줘요). 바꾸려면 '② 그림 맞추기'에서 그 그림을 다시 넣고 '올릴 것: 전체'와 '같은 이름이 있으면: 덮어쓰기'를 골라 주세요."]]],
    ['이미지 작업실', [
      ['여러 장 고치기', `그림 열기(${K('file.open')})나 폴더째 열기로 여러 장을 고르면 그림마다 그림판(탭)이 하나씩 열려요(한 번에 1000개까지. 그림은 볼 때 읽고, 멀리 있는 그림판의 그림은 메모리에서 내려 둬요). ${K('canvas.prev')}·${K('canvas.next')} 글쇠나 탭 줄의 ‹ ›로 앞뒤 그림판을 넘기고, 가운데 숫자를 누르면 그림판 목록에서 바로 가요.`],
      ['그림판 탭', '탭 이름을 두 번 누르면 이름을 바꿔요. 오른쪽 단추로 복제·내보내기·닫기·다른 그림판 모두 닫기를 해요. 그림판이 있을 때 여러 장을 끌어다 놓으면 새 그림판으로 열지, 레이어로 겹칠지 물어요. Shift를 누르고 놓으면 묻지 않고 바로 반대로 넣어요.'],
      ['되돌리기', `${K('edit.undo')}는 지금 보는 그림판(탭)에서 한 일만 차례로 되돌려요. 다른 탭에서 한 일은 그 탭에서 되돌리고, 다른 탭에 다녀와도, 저장된 뒤에도 이 그림판의 다시 하기(${redo})는 그대로 남아요. AI·내보내기 일이 도는 동안 탭을 넘겨도 기록은 그대로예요. 고른 곳을 바꾼 게 마지막이면 고른 곳부터 되돌려요. 그림판을 연 것은 열자마자 누를 때만 되돌려져요. 컷·영상 작업실에서만 보이는 일(컷 자동 배치, 장면 넣기, 컷 작업실에서 그림을 넣으며 놓은 것 등)은 이미지 작업실의 되돌리기·다시 하기로 건드리지 않고, 어느 작업실에서 하는지 알려 줘요.`],
      ['옮기기', '그려진 곳을 누르면 그 레이어가 골라져요. 붓 자국처럼 비친 곳을 누르면 아래 그림이 골라지고, Ctrl을 누르고 누르면 겹친 아래 레이어를 차례로 골라요. 화살표로 1px씩, Shift와 함께면 10px씩 옮겨요.'],
      ['고르기', '네모·동그라미·올가미·마법봉·마법 붓·AI로 고르기. Shift는 더하기, Alt는 빼기예요. 고르는 도구 위쪽 줄에서 경계 흐림을 정하면 새 레이어로·지우기·복사·모자이크·흐리게·가림막의 가장자리가 그만큼 부드러워져요.'],
      ['고른 곳에 하는 일', '고르기 메뉴에서 새 레이어로, 지우기, 흐리게, 모자이크, 색 채우기, 그림판 자르기, 가림막.'],
      ['복사·붙여넣기', 'Ctrl+C·X·V로 고른 레이어를, 고른 곳이 있으면 그 조각을 복사해요. 다른 탭에 붙이면 같은 자리에 들어가요. 고른 곳이 있을 때 Delete는 그곳만 지우고, Esc는 고르기를 풀어요.'],
      ['기본 편집', `새 빈 레이어(${K('layer.new')}, 레이어 칸의 + 단추)는 고른 레이어 바로 위에 투명한 그리기 레이어를 만들어요. 붓·채우기·가리기 붓은 고른 그리기 레이어에 그려요. 채우기(페인트통, ${K('tool.fill')})는 누른 곳과 비슷한 색이 이어진 곳을 지금 색으로 채우고, ${K('layer.fillColor')}은 고른 곳(없으면 그림판 전체)을 채워요. 파일 → '그림판 관리 ▸'의 새 빈 그림판(${K('canvas.new')})으로 크기와 바탕을 정해 빈 그림판을 만들어요. 레이어 메뉴에 그림판 전체 좌우·위아래 뒤집기, 레이어 맨 위로(${K('layer.top')})·맨 아래로(${K('layer.bottom')})가 있어요. 클리핑(${K('layer.clip')})을 켠 레이어는 바로 아래 레이어가 그려진 곳에만 보여서, 삐져나오지 않게 색이나 그림자를 입힐 수 있어요. 투명 잠금(${K('layer.lockA')})을 켠 그리기 레이어는 이미 그려진 곳에만 칠해져요. 그라디언트(${K('tool.gradient')})는 끌어서 색이 서서히 바뀌게 칠해요. 붓과 지우개의 '손떨림 보정'을 올리면 선이 매끈해지고, 펜 태블릿은 누르는 힘에 따라 굵기가 바뀌어요.`],
      ['색 고르기', `붓·도형·채우기·그라디언트 도구의 위쪽 줄에서 '색…'을 누르거나 ${K('tool.colors')}를 누르면 색 고르기 창이 열려요. 무지개 띠에서 색을 고르고 네모에서 밝기와 선명함을 맞춰요. 최근에 쓴 색과 색 견본도 여기서 꺼내고, ${K('tool.swapColors')}로 지금 색과 바탕색을 서로 바꿔요. 창은 띄워 둔 채로 그릴 수 있어요.`],
      ['붓 종류', "붓 도구의 위쪽 줄에서 '딱딱한 붓 ▾'을 누르면 부드러운 붓(가장자리가 흐려요)과 에어브러시(지나갈수록, 머물수록 쌓여요)로 바꿀 수 있어요. 펜 태블릿을 쓰면 누르는 힘으로 굵기와 진하기가 바뀌게 켤 수 있어요. 마음에 드는 붓은 이름을 적어 '내 붓'으로 담아 둬요. 지우개도 '부드럽기'를 올리면 가장자리가 부드럽게 지워져요."],
      ['여러 색 그라디언트', "그라디언트 도구에서 '여러 색…'을 누르면 색을 셋 넘게 넣고, 색마다 자리와 진하기를 정할 수 있어요. 무지개·노을 같은 미리 만든 것을 고르거나, 만든 것을 '내 그라디언트'로 담아 둬요. '두 색으로'를 누르면 시작 색과 끝 색만 쓰는 모양으로 돌아가요."],
      ['가림막 붓', `가림막 붓(${K('tool.mask')})으로 칠하면 고른 레이어에서 칠한 곳이 가려져요. 지우는 게 아니라서 위쪽 줄에서 '다시 보이기'를 고르거나 Alt를 누른 채 칠하면 돌아와요. 굵기와 가장자리 부드럽기를 바꿀 수 있고, 레이어 메뉴의 가림막에서 뒤집거나 없앨 수 있어요.`],
      ['채우기의 틈 막기·참고할 곳', "선이 살짝 끊겨 색이 새어 나가면 채우기 도구 위쪽 줄의 '틈 막기'를 켜 보세요. '참고할 곳'을 '선화 레이어'로 두면 색을 칠한 뒤에도 선만 보고 채워요. 선이 그려진 레이어를 고르고 레이어 메뉴의 '선화 레이어로 쓰기'를 누르면 선화로 정해져요."],
      ['자유 변형', `${K('layer.warp')}를 누르면 레이어의 네 모서리를 따로 끌어 비틀거나, '원근'을 골라 멀어지는 것처럼 기울여요. Enter로 적용하고 Esc로 그만둬요. 글자·말풍선·도형은 적용하면 그림이 되고, ${K('edit.undo')}로 되돌릴 수 있어요.`],
      ['좌우 대칭·자', `붓과 지우개의 위쪽 줄 '대칭·자 ▾'에서 '좌우 대칭'(${K('tool.sym')})을 켜면 그림판 가운데 선 맞은편에도 똑같이 그려져요. '자'를 가로·세로나 45도씩으로 두면 끄는 방향으로 선이 곧게 그어져요. 좌우 대칭은 딱딱한 붓과 지우개에서 돼요.`],
      ['PSD 열기와 내보내기', "포토샵 파일(PSD)을 그림처럼 열거나 끌어다 놓으면 레이어·묶음·불투명도·섞는 법·클리핑이 그대로 들어온 새 그림판이 열려요. 글자·스마트 오브젝트는 그림으로 들어오고, 그림이 없는 보정 레이어는 건너뛰어요. 파일 메뉴 'PSD 열기·내보내기, 여러 크기로 내보내기 ▸'의 'PSD로 내보내기 (레이어째)'나 내보내기 창의 '레이어째 PSD로 내보내기'를 누르면 레이어를 합치지 않고 저장해요. 16비트·CMYK 파일과 PSB는 열 수 없어요."],
      ['레이어 정리', '레이어 목록에서 Ctrl을 누르고 누르면 여러 개, Shift는 이어서 골라요. 그림판에서는 Shift를 누르고 눌러 여러 개를 골라 같이 옮겨요. 줄을 끌어 순서를 바꾸고, 아래 칸에서 불투명도·섞는 법·아래와 합치기·모두 합치기를 해요. 오른쪽 단추로 이름 바꾸기·숨기기·잠그기·그림판에 맞추기도 돼요. 레이어가 많아도 끌거나 붓으로 그리는 동안은 그림판만 다시 그려서 부드럽게 움직이고, 레이어·속성 패널은 손을 떼면 바뀌어요.'],
      ['레이어 묶기', `레이어를 여러 개 골라 ${K('layer.group')}로 묶어요(풀기는 ${K('layer.ungroup')}). 그림판에서 누르면 묶음째 골라져 같이 움직이고, 하나만 고르려면 Alt를 누르고 눌러요. 레이어 목록에서 묶음을 접고 펴고, 묶음째 숨기기·잠그기·불투명도를 바꿔요. 줄을 묶음 안으로 끌어 넣을 수도 있어요.`],
      ['글자', '글자 도구(T)로 그림을 누르면 그 자리에 바로 적어요. 넣은 글자는 다시 누르거나 두 번 누르면(Enter도) 그 자리에서 고치고, 모서리를 끌어 키우면 또렷하게 다시 그려요. 네온·자막 띠·금빛·효과음 같은 모양과 글꼴·테두리·후광·그림자는 위쪽 줄과 속성 탭에서 바꿔요. 글자의 일부를 지우거나 뒤틀면 그림이 되고, Ctrl+Z로 다시 글자로 돌아와요.'],
      ['말풍선·효과음·도형', `그림 위에 말풍선·효과음·도형·카메라 틀을 바로 얹어요. 옮기기 도구 위쪽 줄의 말풍선·효과음·도형·카메라 틀 단추(▾), 레이어 메뉴 맨 위, 그림판 우클릭 '여기에 말풍선 넣기'로 넣어요(말풍선은 ${K('layer.addBubble')}). 효과음 탭의 그림 효과음도 눌러서·끌어서 그림판에 놓아요.`],
      ['말풍선 고치기', '말풍선을 두 번 누르거나 Enter를 누르면 그 자리에서 대사를 고쳐요. 꼬리 끝의 노란 점을 끌어 말하는 사람 쪽으로 돌리고, 모서리로 키우면 글자와 선도 같이 커져요. 종류·모양·선·색·꼬리·내 모양은 속성 탭에서 바꿔요. 레이어 목록에서 Ctrl을 누르고 말풍선을 여럿 고르면, 속성 칸에서 바꾼 종류·글꼴·색 같은 설정이 고른 말풍선 모두에 들어가요(대사는 보던 말풍선만 바뀌어요).'],
      ['대사 번역·다듬기', `말풍선이나 글자 레이어를 고르고 ${K('layer.aiText')}를 누르면 제미나이로 번역하거나 다듬어요. 속성 칸·우클릭 메뉴의 'AI로 번역·다듬기…'도 같아요. 하나면 후보 셋 중에 고르고, 아무것도 안 고르면 이 그림판의 대사를 모두 한 번에 바꿔요. ${K('edit.undo')} 한 번이면 돌아와요.`],
      ['도형 도구', 'U로 끌면 네모·동그라미·별·하트·폭발·둥근 네모 같은 도형 레이어가 돼요. 나중에 모양·칠·테두리를 속성에서 고쳐요. 선과 화살표는 그리기 레이어에 그려요.'],
      ['컷 페이지로', "레이어 메뉴의 '컷·영상 작업실로 보내기 ▸ 이 그림판을 컷 페이지로 열기'를 누르면 그림은 꽉 찬 컷 하나로, 말풍선·글자·도형·틀은 같은 자리의 컷 요소로 옮겨져서 컷 작업실에서 이어 만들어요. 좌우로 뒤집은 글자도 뒤집힌 채 들어가고, 컷 작업실 속성 칸의 '좌우로 뒤집기'를 끄면 풀려요. 가림막은 컷 요소에 없어서 빠져요. 자동 흰칠 검토를 마치지 않은 그림판이면 먼저 물어요."],
      ['붓 크기와 색 뽑기', '붓·지우개·가리기 붓·마법 붓은 마우스 자리에 칠할 크기가 동그라미로 보여요. [ ]로 굵기를 바꾸고, 붓·도형·글자에서 Alt를 누르고 누르면 그 자리 색을 뽑아요. 색 칸 옆 스포이트 단추로 화면 어디서든 색을 뽑아요.'],
      ['가리기와 자동 흰칠', `가리기 붓(K)으로 칠하거나 끌어서 흰칠·모자이크·흐리게·AI로 지우기를 해요. 넓은 곳은 가리기 붓으로 테두리만 그리고 흰칠 채우기(${K('tool.cfill')})로 안쪽을 눌러 한 번에 메워요. 위쪽 줄의 자동 흰칠(${K('ai.censor')})은 AI가 가릴 곳을 찾아 모양대로 가리고, 가린 곳 지우개(X)로 덜어 내요.`],
      ['여러 장 자동 흰칠', `AI 칸의 '열린 그림판 모두 자동 흰칠'(${K('ai.censorAll')})이나 '같은 폴더 그림판 자동 흰칠'로 그림판마다 흰칠 레이어를 얹어요. 도는 동안 아래 상태 줄에서 진행을 보고 멈출 수 있고, 멈춰도 그때까지 한 그림판은 남아요. 아직 찾고 있는 그림판은 내보내지 않아요. 멈추거나 오류로 못 찾은 그림판은 탭에 !로 남고 알림과 AI 작업 패널에도 남아요. 다시 하면 그 그림판의 예전 자동 흰칠이 새 결과로 바뀌어요(검토 줄에서 고친 것이 있었으면 알려 줘요. 예전 것은 ${K('edit.undo')}). '원래 레이어와 함께 움직이기'를 꺼 둔 흰칠도 다시 찾으면 원래 그림에 다시 붙어요.`],
      ['흰칠 넓히기·흐리게', `자동 흰칠이나 직접 가린 흰칠이 모자라면 '여유 +'(${K('cover.padUp')})로 바깥으로 넓히고, 경계가 딱딱하면 '흐리게 +'(${K('cover.softUp')})로 바깥 경계만 부드럽게 해요. 검토 줄, 흰칠 레이어의 속성 칸, 컷 작업실의 자동 흰칠 속성 칸에 단추가 있어요. 고른 흰칠이 없으면 이 그림판(컷 작업실은 이 페이지)의 자동 흰칠 모두에 해요. 몇 번을 눌러도 처음 흰칠에서 다시 만들어서 뭉개지지 않고, 0으로 돌리거나 '처음으로'를 누르면 처음 그대로예요.`],
      ['흰칠 채우기', `흰칠 채우기(${K('tool.cfill')})로 테두리 안을 누르면 그 안이 한 번에 흰칠돼요(${K('edit.undo')} 한 번으로 되돌려요). 위쪽 줄의 '경계로 볼 것'에서 흰칠 테두리만(가리기 붓·자동 흰칠로 칠한 곳)이나 그림 선까지(그림의 선과 색이 바뀌는 곳도, 허용 범위로 정해요)를 골라요. '틈 메우기'만큼 작은 틈은 막힌 것으로 보고, '경계 넘치기'만큼 테두리 밑으로 더 덮어서 가장자리에 반투명한 틈이 남지 않아요. 가리는 방식(흰칠·모자이크·흐리게)과 흰칠 색은 가리기 붓과 같아요. 테두리에 틈이 있어 그림 가장자리까지 크게 번지면 채우지 않고 알려 줘요: 틈 메우기를 올리거나 붓으로 틈을 이어요. 검토 줄에서는 G예요.`],
      ['자동 흰칠 검토', `다 찾으면 탭 줄 아래에 검토 줄이 떠요(AI 칸의 자동 흰칠 검토, ${K('ai.czReview')}). ←/→로 넘기고, V를 누르고 있으면 흰칠 없이 원래 그림이 보여요. B로 흰칠을 더 칠하고, G(흰칠 채우기)로 테두리 안을 한 번에 메우고, E로 덜어 낸 뒤 Enter로 '확인 끝'이에요(탭에 ✓, 못 찾은 그림판은 !). 흰칠이 하나도 없는 그림판에서 Enter를 누르면 '흰칠 없이 확인할까요?'를 한 번 물어요. Enter로 다음 그림판에 넘어간 바로 뒤에 ${K('edit.undo')}를 누르면 방금 한 확인 끝을 풀고 앞 그림판으로 돌아가요. 이 키들은 그림 쪽에 초점이 있을 때 들어요(옆 패널을 누른 뒤에는 그 패널 키, 자르기 도구에서 Enter는 자르기).`],
      ['검토 마치기', "'모두 확인했어요 → 내보내기'는 범위 '모두'로 내보내기 창을 열어요. 확인하지 않은 그림판이 있으면 내보낼 때, 컷 페이지로 열거나 컷으로 돌려보낼 때 한 번 더 물어요. 확인 표시는 작업에 남아서 다시 열어도 이어서 봐요."],
      ['자르기', '자르기 도구(C)로 남길 곳을 끌어서 골라요. 위쪽 줄에서 4:5·1:1·9:16 같은 비율을 고르면 그 비율로만 끌리고, ⇄로 가로세로를 바꿔요. Enter로 자르고 Esc로 그만둬요. 「모두 자르기」는 열린 그림판을 같은 자리·같은 비율로 한 번에 잘라요. 고른 곳이 있으면 위쪽 줄의 「자르기」로 그 네모만큼 잘라요.'],
      ['수평 맞추기', `기운 그림은 자르기 도구(C) 위쪽 줄의 '수평 맞추기'나 ${K('canvas.level')}를 누르고, 바닥·수평선처럼 수평이어야 할 선을 따라 그어요. 그만큼 그림이 똑바로 돌아가요(세로로 그으면 수직). 빈 모서리는 그림을 조금 키워 채우거나 그림판을 잘라 내요. 기울기 막대·숫자로 더 다듬고 '처음대로'로 돌려요.`],
      ['그림판 크기', `그림 크기(${K('canvas.size')})는 레이어까지 같이 절반·2배·긴 쪽 1080처럼 키우거나 줄여요. 그림판 크기 바꾸기(${K('canvas.extend')}, 속성 탭의 '캔버스 크기…' 단추와 같아요)는 기준 자리를 정해 여백을 붙이거나 잘라요. 1:1·4:5 비율 맞추기는 그림이 다 보이게 여백을 붙이고, 늘어난 곳은 투명하게 두거나 바탕색으로 채워요. 범위를 고르면 같은 폴더나 열린 그림판 모두에 한 번에 해요.`],
      ['보정', '레이어를 고르면 오른쪽 속성에 밝기·대비·곡선이 나와요. 아무것도 안 고르면 전체 보정이에요. 더 세밀한 보정은 그 아래 고급 보정 칸에서 해요.'],
      ['고급 보정', '레이어를 고르고(안 고르면 그림판 전체) 속성 탭 보정 칸 아래쪽에서 곡선·레벨(RGB·빨강·초록·파랑, 뒤에 밝기 분포가 보여요), 색깔별(빨강~자주 8색마다 색조·채도·밝기), 효과(또렷하게·필름 알갱이·색 바램·분할 톤)를 바꿔요. 막대를 한 번 끈 것이 되돌리기 한 번이고, 누르고 원본 보기로 전후를 견줘요.'],
      ['필터 파일', "'.cube LUT 불러오기'로 사진 앱·영상 편집에서 쓰는 3D 필터(.cube)를 넣고 세기로 정도를 정해요. 한 번 넣은 필터는 목록에 남아 다른 그림판·다른 작업에서도 바로 골라요."],
      ['색 맞추기', `레이어 메뉴의 '다른 그림 색에 맞추기'(${K('layer.colorMatch')})에서 다른 그림판·레이어·보관함 그림을 누르면 그 밝기·색 분위기로 맞춰요. 보관함 그림을 그 칸에 끌어다 놓아도 되고, '다른 그림판 모두를 이 그림 색에 맞추기'로 같은 캐릭터 여러 장의 색감을 한 번에 맞춰요.`],
      ['보정 도우미', '속성 탭의 보정 위에 자동 보정, 누르고 원본 보기(\\ 글쇠를 누르고 있어도 돼요), 보정 복사·붙여넣기, 다른 그림판 모두에 같은 보정이 있어요. 보정 프리셋 견본을 누르면 그 색감이 한 번에 들어가고, 지금 보정을 내 프리셋으로 저장해 다른 그림에도 써요.'],
      ['뒤틀기', `뒤틀기(${K('layer.liquify')}) 창에서 W 밀기·B 부풀리기·S 오므리기·C 돌리기·R 되돌리기 붓을 골라요. [ ]로 붓 크기, Ctrl+Z로 한 획씩 되돌리고, 「원래 그림 보기」를 누르고 있으면(\\ 글쇠도) 고치기 전 그림이 보여요.`],
      ['다른 그림판에도 넣기', '서명이나 워터마크 레이어를 오른쪽 단추로 눌러 다른 그림판 모두(또는 같은 폴더 그림판)에 같은 자리로 넣어요. 그림판 크기가 달라도 비율대로 맞춰요. 빼고 싶은 그림판에서 Ctrl+Z를 누르면 그곳에서만 빠져요.'],
      ['내보내기', `${K('file.export')}는 지금 그림판을 원래 이름·형식으로 바로 저장해요. ${K('file.exportDlg')} 창에서 범위(지금·같은 폴더·모두), 형식, 크기, NAI 정보를 골라 폴더 모양 그대로 한 번에 저장해요. NAI 정보는 투명도에 숨은 것까지 기본으로 지워요. 보관함의 폴더째 저장은 고치기 전 원래 파일이에요. 그 창에서 '남기고 저장'을 골라도 그 창에서만 기억하고, 여기의 NAI 정보는 따로예요. 고친 그림을 저장할 곳에 바로 반영하는 것은 그림판 저장(${K('file.saveChanged')})이에요.`],
      ["고른 곳 다듬기", "고른 곳이 있을 때 위쪽 줄의 '다듬기 ▾'나 고르기 메뉴에서 '고른 곳 넓히기…', '고른 곳 좁히기…', '고른 곳 가장자리 번지게…'를 골라요. 몇 px만큼 할지 직접 적으면, 다음에는 마지막에 쓴 값이 처음부터 들어 있어요. 좁히기는 그림판 가장자리에 닿은 곳도 같이 줄어요. 번지게 하기는 고른 곳 가장자리가 안팎으로 서서히 흐려져서, 새 레이어로 떼어 내거나 지울 때 경계가 부드러워요. 모두 Ctrl+Z로 되돌려요."],
      ["고른 곳 저장·불러오기", "다시 쓸 고른 곳은 '고른 곳 저장…'으로 이름을 붙여 이 그림판에 남겨요. 작업을 저장하면 같이 남고, 그림판을 잘라도 자리가 따라가요. 그림 크기·그림판 크기를 바꾸거나 돌린 뒤에는 자리가 어긋날 수 있어요. '저장한 고른 곳 불러오기…'에서 이름을 고르고 새로 고르기·더하기·빼기·겹친 곳만 가운데 하나로 불러와요. '다듬기 ▾' 메뉴 아래쪽에서 이름을 누르면 바로 새로 골라요. 필요 없어진 것은 불러오기 창의 '지우기'로 지워요."],
      ["테두리 선 긋기", "'고른 곳 테두리 선 긋기…'로 고른 곳 둘레에 선을 그어요. 굵기(px), 색, 자리(바깥쪽·가운데·안쪽)를 정하고, 고른 레이어에 바로 긋거나 '새 레이어에 긋기'로 원래 그림은 두고 그 위 새 레이어에 그어요. 선이 레이어 그림 밖으로 나가면 그림이 알아서 넓어져요. Ctrl+Z 한 번이면 돌아가요. 잠긴 레이어와 보정 레이어에는 긋지 않고, 숨긴 레이어를 골랐으면 새 레이어에 그어요."]]],
    ['그림판 저장', [
      ['저장과 내보내기', `저장은 한 번 골라 둔 폴더(저장할 곳)에 그림판 이름으로 바로 써요. 같은 이름은 처음엔 덮어써서, 그림을 연 폴더를 고르면 고친 것이 원래 파일 자리에 바로 반영돼요. 같은 이름의 파일을 처음 덮어쓸 때와, 덮어쓰면 NAI 정보가 지워지거나 크기가 줄어들 때는 먼저 물어요(번호 붙여 새로 저장할 수도 있어요). 내보내기(${K('file.export')}·${K('file.exportDlg')})는 다른 곳에 따로 만드는 사본이고 ● 표시와 상관없어요.`],
      ['고친 그림판', `그림판을 연 뒤나 마지막으로 저장한 뒤에 고친 그림판은 탭 이름 옆에 ●가 붙고, 탭 줄 오른쪽에 '저장 안 한 그림판 N'이 보여요(누르면 모두 저장). 연 채 고치지 않은 그림판은 저장할 것이 없어요. 표시는 작업에 남아서 다시 켜도 이어져요. 저장 안 한 그림판을 닫거나 다른 작업으로 바꿀 때는 한 번 알려 줘요.`],
      ['저장 명령', `${K('file.saveChanged')} 고친 그림판 모두 저장, ${K('file.saveCur')} 지금 그림판 저장, ${K('file.saveAll')} 열린 그림판 모두 저장. 탭 우클릭 메뉴와 파일 메뉴에도 있어요. 처음 저장할 때 저장할 곳과 설정을 물어요. 자동 흰칠을 확인하지 않은 그림판이 있으면 내보낼 때처럼 한 번 더 물어요.`],
      ['저장 설정', "파일 메뉴의 '그림 저장 설정…'에서 저장할 곳(폴더 고르기·바꾸기), 형식(원래 형식·PNG·JPG·WebP)과 화질, 크기(절반·원래·2배), NAI 정보(저장은 처음엔 남기기, 지우기를 고르면 투명도에 숨은 것까지), 파일 이름 뒤에 붙일 말(예: _고침), 같은 이름이 있으면 덮어쓰기·번호 붙여 새로, 보관함 폴더 모양대로 하위 폴더, 고칠 때마다 바로 저장(손을 멈추고 2초 뒤 한 장씩, 처음엔 꺼짐)을 골라요. 저장할 곳은 작업마다, 나머지는 이 컴퓨터에 기억해요."],
      ['저장되는 곳', app ? '설치판은 고른 폴더에 바로 써요. 폴더를 옮기거나 지웠으면 알려 주고 다시 고르게 해요.' : "HTML판(크롬·엣지)은 고른 폴더에 바로 써요. 브라우저를 다시 켜면 처음 저장할 때 그 폴더에 쓸 허락을 한 번 더 물어요(고칠 때마다 바로 저장은 허락을 받은 뒤부터 돼요). 폴더를 고를 수 없는 브라우저는 내려받기(여러 장은 ZIP)로 저장해요."],
      ["용량 맞추기", "그림 저장 설정 창과 그림판 내보내기 창에서 '용량 맞추기'를 켜고 MB를 적으면, 파일이 그 용량을 넘지 않게 저장해요. JPG·WebP는 화질을 조금씩 낮춰 넘지 않는 가장 좋은 화질을 찾아요. 화질을 많이 낮춰도 크면 그때만 그림 크기를 줄여요. PNG는 화질로 줄일 수 없어서, 'PNG가 넘을 때' 칸에서 '크기를 줄여서 PNG 그대로', 'WebP로 바꿔서 맞추기', 'JPG로 바꿔서 맞추기 (투명한 곳은 흰색)' 중에서 골라요. 다 되면 알림에 실제 용량과 무엇을 바꿨는지 알려 줘요. 1MB는 1,000,000바이트로 계산해서, 올리는 곳의 한도보다 살짝 작게 맞춰요."],
      ["용량 맞추기와 형식", "저장할 때 PNG를 WebP·JPG로 바꾸면 이름 끝이 다른 새 파일이 생기고, 원래 PNG 파일은 그대로 남아요. 바뀐 WebP·JPG에는 NAI 정보(프롬프트 글)가 남지 않아요. '크기를 줄여서 PNG 그대로'는 같은 이름으로 저장해서, 원래 파일 자리에 덮어쓰기 전에 한 번 물어요. 긴 쪽이 16383px보다 긴 그림은 WebP로 만들 수 없어서 'PNG가 넘을 때'에서 '크기를 줄여서 PNG 그대로'나 'JPG로 바꿔서 맞추기'를 골라 주세요."]]],
    ['컷 작업실', [
      ['되돌리기', `${K('edit.undo')}는 컷 작업실에서 한 일만 되돌려요. 이미지 작업실 그림판에서 한 일은 이 작업실에서 되돌아가지 않아요(마지막 일이 그런 일이면 알려 줘요). 다른 작업실을 오가거나 거기서 되돌려도 컷 작업실의 다시 하기는 그대로 남아요.`],
      ['그림 놓기', '보관함 그림을 페이지 아무 데나 끌어다 놓으면 그림 비율대로 컷이 생기고, 컷 위에 놓으면 그 컷에 담겨요. 보관함에서 두 번 눌러도, 컴퓨터의 그림 파일을 끌어 놓거나 붙여넣어도 돼요. 여러 장을 빈 곳에 놓으면 놓은 자리에서 아래로 이름의 숫자 차례(1, 2, 10)로 컷이 돼요. 컷을 두 번 누르면 컷 안의 그림을 옮겨요.'],
      ['빈 컷 채우기', `보관함에서 여러 장을 골라 빈 컷 위에 끌어 놓거나 Enter를 누르면, 또는 페이지 속성의 '고른 그림으로 컷 채우기'를 누르면, 빈 컷을 위에서 아래로, 같은 줄은 왼쪽부터 번호 차례대로 채워요. ${K('cut.open')}로 여러 장을 열어도 빈 컷부터 채워요. 남는 그림은 페이지에 있는 것 맨 아래에 차례로 새 컷으로 붙고(방금 채운 컷 위에 겹치지 않게), 페이지가 모자라면 그만큼 늘린 뒤 알려 줘요. 컷 채우기 단추는 남는 그림으로 새 페이지를 만들어요. 빈 곳에 끌어 놓으면 놓은 자리부터 아래로 놓여요.`],
      ['투명한 그림', '배경이 투명한 그림(누끼)은 보관함에 \'투명\' 표시가 붙어요. 그림이 든 컷 위에 놓으면 바탕 그림은 두고 그 위에 겹치고, 빈 곳에 놓으면 테두리·바탕 없는 컷이 돼요. 바탕 그림을 바꾸려면 Alt를 누른 채 놓아요. 컷의 \'그림 뒤\'에서 바탕을 비우거나 색을 칠해요.'],
      ['우클릭', '우클릭 메뉴의 \'여기에 말풍선·글자·컷 넣기\'와 \'여기에 붙여넣기\'는 누른 자리에 놓아요. 글자 도구(T)도 내 기본 모양으로 넣고 바로 적게 해 줘요.'],
      ['웹툰', '세로로 자동 배치로 그림을 아래로 쌓아요. 기본은 여백·테두리 없이 이어지는 웹툰이고, 새 페이지에 쌓을 수도 있어요. 긴 페이지는 폭에 맞춰 맨 위부터 보여요. 휠·오른쪽 스크롤 막대·PageUp·PageDown·Home·End로 오르내리고, Ctrl+휠이 확대예요. 내보내기에서 세로로 잘라 여러 장으로 저장해요.'],
      ['화면', `${K('cut.fit')}이나 배율 단추를 누르면 화면에 맞춰요. 한 번 더 누르면 폭 맞춤과 페이지 전체 보기를 오가요. ${K('cut.zoom100')}은 실제 크기예요. 요소 목록에서 고르거나 컷 모양을 넣으면 그쪽으로 화면이 가요.`],
      ['도구', 'V 고르기, C 컷, S 선으로 자르기, K 가리기(이미지 작업실의 가리기 붓과 같은 키), B 말풍선, T 글자, L 집중선, P 펜. Shift를 누르고 누르면 여러 개를 함께 골라요. 화살표로 1칸씩, Shift와 함께면 10칸씩 옮겨요.'],
      ['단축키', `${K('cut.exportDlg')} 이 페이지 내보내기, ${K('cut.open')} 그림 파일을 열어 페이지에 놓기, ${K('cut.censor')} 고른 컷 자동 흰칠(고른 컷이 없으면 이 페이지의 컷), ${K('cut.aiText')} 고른 대사 AI로 번역·다듬기, E 가리기 지우개, B(지우개를 쓰는 중) 다시 칠하기, [ ] 붓 크기, F2 이름 바꾸기. 이미지 작업실에서는 같은 키가 그 작업실 일을 해요.`],
      ['손잡이', `모서리·변을 끌어 크기를, 위쪽 동그라미를 끌어 돌려요(Shift는 15도씩). ${K('cut.selectAll')} 모두 고르기, ${K('cut.dup')} 복제, ${K('cut.backward')}·${K('cut.forward')} 순서, 빈 곳을 끌면 여러 개를 골라요.`],
      ['여럿 고르기', '여럿을 고르면 둘레 상자가 생겨요. 모서리를 끌면 함께 커지고(글자 크기·꼬리도 같이), 위 동그라미로 함께 돌려요(Shift는 15도씩). 오른쪽 설정은 고른 같은 종류 모두에 들어가고, 값이 서로 다르면 \'여러 값\'으로 보여요. 묶은 것 중 하나만 다루려면 Alt를 누른 채 눌러요. Ctrl+A와 빈 곳 끌기에는 잠근 것·숨긴 것이 들어가지 않고, 화살표·지우기에도 안 걸려요.'],
      ['복사·붙여넣기', `${K('cut.copy')}·${K('cut.cutEl')}·${K('cut.paste')}로 요소를 복사해 붙여요(우클릭의 '여기에 붙여넣기'는 누른 자리에). 다른 작업에 붙여 넣은 컷의 그림도 그 작업의 보관함에 들어가서, 붙인 작업에서도 이미지 작업실에서 고치기와 AI를 쓸 수 있어요.`],
      ['설정 칸', '숫자 칸은 화살표 키로 여러 번 바꿔도 되고, 보정·톤·효과선·후광 같은 값은 막대를 끌면서 바로 봐요. 손을 떼거나 칸을 떠나면 한 번만 기록돼서 되돌리기도 한 번이에요.'],
      ['마지막 설정', '컷 테두리·모서리, 말풍선과 글자의 글꼴·크기·색·모양, 펜 테두리, 가리기 세기·부드럽게는 마지막에 바꾼 값으로 다음 것이 만들어져요. 내 모양 ★ 기본이 있으면 그것이 먼저예요.'],
      ['말풍선', '오른쪽의 종류 견본을 고르고 말풍선 도구(B)로 누르거나 끌어서 놓으면 그 자리에서 바로 대사를 적어요. 두 번 누르거나 Enter를 누르면 다시 그 자리에서 고쳐요. 꼬리 끝의 노란 점을 끌어 방향을 바꾸고, 말풍선 여럿을 함께 골라 이어 붙일 수 있어요. 모양·선(펜, 붓, 스케치, 점선)·겹줄·번짐·손맛을 따로 바꿀 수 있어요.'],
      ['말풍선 크기', '새 말풍선은 \'글자에 맞춰 크기 자동 조절\'이 켜져 있어서 대사·글자 크기·글꼴·굵게·세로쓰기·모양을 바꾸면 크기가 저절로 맞춰져요. 손잡이로 크기를 바꾸면 꺼져요. 크기가 바뀌어도 꼬리가 밖으로 나온 길이는 그대로라서, 글자를 키워도 꼬리가 말풍선 안에 묻히지 않아요.'],
      ['글자 꾸밈', '글자를 고르면 오른쪽에 글자 모양 견본 16가지가 보여요. 이중 테두리, 흔들림, 휘기, 입체, 후광, 그림자, 배경 띠를 따로 맞출 수 있어요. 위쪽 줄의 효과음에서 효과음 글자를 바로 넣어요.'],
      ['내 모양', '말풍선이나 글자의 지금 모양을 저장하면 미리 보기가 생겨요. 별표를 켜면 새로 넣을 때 그 모양으로 들어가요.'],
      ['효과음', '왼쪽 효과음 탭에서 찾아 누르거나 끌어 놓아요. 놓은 뒤 색 입히기·테두리·뒤집기를 바꾸고, 오른쪽 \'모양\'에서 먹선·흰 테두리·흰펜을 바꾸거나 \'흰 배경 지우기\'로 흰 바탕을 지워요.'],
      ['효과음 팩', '효과음 탭의 \'효과음 팩 넣기…\'로 ZIP이나 그림을 넣으면 이 컴퓨터에 남아서 모든 작업에서 써요(탭에 파일을 끌어다 놓아도 돼요). index.json이 있는 팩은 세 모양을 다 읽고, 흰 바탕 그림은 흰 곳을 지우고 넣어요. 묶음 이름을 눌러 접고 펴요. 내가 넣은 것은 우클릭으로 하나씩, ×로 팩째 빼요.'],
      ['컷 분위기', '컷을 고르면 밤·회상·몽환·긴장·공포·흑백 톤·노을·속도감을 고를 수 있어요. 보정, 스크린톤, 컷 안 효과선도 직접 맞추고, 다른 컷에 복사해 붙여요.'],
      ['컷 더 다루기', '컷 나누기에서 직선·곡선으로 자르고, 12가지 모양으로 나눠요. 똑같이 나누기와 직선·곡선 자르기는 돌린 컷도 되고, 바탕 그림과 겹친 그림은 페이지의 같은 자리에 그대로 이어 보여요(겹친 그림은 걸친 조각에만 남아요). 보관함 그림을 Shift를 누른 채 컷에 놓으면 그 컷에 겹쳐져요(열 장까지). 도형·틀에서 도형, 색 화면, 카메라 틀(뷰파인더·REC·영화 띠·비디오테이프·필름)을 넣어요.'],
      ['펜과 가리기 붓', '펜 도구(P)로 페이지 위에 그려요. 이어 그으면 한 그림에 모여요. 타블렛의 누르는 힘(마우스는 빠르기)으로 굵기가 바뀌고 획의 처음과 끝이 가늘어져요(오른쪽에서 끌 수 있어요). E는 가리기 지우개로, 지나간 곳의 가리기(붓·네모·타원)와 자동 흰칠을 덜어 내요. B를 누르면 다시 칠해요. [ ]로 펜·붓·지우개 크기를 바꾸고, 한 번 그은 것은 Ctrl+Z로 되돌려요.'],
      ['가리기', `가리기 도구(K)를 고르면 오른쪽에서 네모·타원·붓으로 칠하기와 모자이크·흐리게·흰칠, 부드럽게를 정해요. 돌린 가리기도 돌린 모양 그대로 가려요. 위쪽 줄의 자동 흰칠(${K('cut.censor')})은 고른 컷(없으면 이 페이지의 컷)에서 가릴 곳을 찾아 가려요.`],
      ['자동 흰칠', '자동 흰칠은 컷 안 그림을 옮기거나 키우거나 돌려도, 컷 크기를 바꾸거나 나눠도 그림을 따라가고 컷 밖으로 나가지 않아요. 컷을 옮기면 함께 따라가고 컷을 지우면 함께 지워져요. 요소 목록에서 차례를 바꿔도 제 컷 바로 위에 붙어 있어요. 흰칠 때 안 보이던 곳이 컷 안에 들어오면 주황 점선으로 알려 주니 그 컷만 다시 해요. 모든 페이지의 컷을 한 번에 할 수 있고(아래 상태 줄의 AI 작업에서 멈춰요), 가리는 법을 흰칠·모자이크·흐리게나 원하는 색으로 바꿔요.'],
      ['컷 속 그림에 AI', "그림이 든 컷을 고르면 오른쪽 AI 칸에서 배경 지우기(같은 컷의 겹친 그림으로), 화질 2배·4배(보이는 자리 그대로), 선화, 자동 흰칠을 해요. 겹친 그림을 목록에서 고르면 그 그림에 해요."],
      ['이미지 작업실에서 고치기', `AI 칸의 '이미지 작업실에서 고치기'(${K('ai.cutEdit')})로 컷 그림을 그림판으로 열어, 가리기 붓이나 AI로 지우기 같은 것으로 고쳐요. 그림판을 연 뒤에 컷 그림이 바뀌었으면(화질 키우기 등) 예전 그림판을 볼지, 지금 그림으로 새로 열지 물어요. 예전 그림판을 돌려보내면 바뀐 그림을 덮어쓰거든요.`],
      ['컷으로 돌려보내기', `다 고치면 위 줄이나 탭 우클릭의 '컷으로 돌려보내기'(${K('ai.toCut')})를 눌러요. 그 컷에 보이는 자리 그대로 새 그림이 들어가고, ${K('edit.undo')}로 되돌려요. 고치면서 넣은 말풍선·글자·효과음 그림은 그림에 굳지 않고 컷 위 같은 자리에 따로 놓여서, 컷 작업실에서 대사를 고치고 번역할 수 있어요. 다시 보내면 그림판에서 고친 말풍선·글자만 새것으로 바뀌어요. 컷 작업실에서 고친 것(번역·옮기기·꾸미기)과 컷에서 지운 것은 그대로 두고, 같은 말풍선을 양쪽에서 다 고쳤으면 어느 쪽을 둘지 물어요. 그림판에서 지우거나 숨긴 말풍선은 컷에서도 빠지고, 보낸 뒤 무엇이 어떻게 됐는지 알려 줘요.`],
      ['요소 목록', '아무것도 고르지 않으면 오른쪽에 요소 목록이 보여요(요소를 고르면 오른쪽 맨 아래에서 봐요). 눌러서 고르고, 숨기고, 잠가요. 줄을 끌어 앞뒤 차례를 바꾸고, 이름을 두 번 누르거나 F2를 누르면 이름을 바꿔요. 우클릭으로 이름 바꾸기·숨기기·잠그기·맨 앞·맨 뒤를 해요. 컷·말풍선·집중선·손그림은 \'전체 진하기\'를, 가리기를 뺀 모든 요소는 \'섞는 법\'(곱하기·스크린 등)을 바꿔요.'],
      ['내보내기', '페이지를 자르기 높이마다 따로 그려서 아주 긴 웹툰도, 2배로도 저장돼요. 긴 페이지는 1280마다 자르기가 기본이에요. 한 장으로 만들 수 없는 길이(WebP는 16383px)면 알아서 똑같이 나눠요. 작업에 넣은 글꼴이 다 올라온 뒤에 그려요.'],
      ['가린 판·원본 판', '가리기를 쓴 작업이면 내보내기 창의 \'가리기\'에서 가린 판(공개용)·원본 판·둘 다를 골라요. 원본 판은 가리기와 자동 흰칠을 빼고 그리고, 파일 이름 끝에 _원본이 붙어요. 둘 다는 가림·원본 폴더로 나눠 한 번에 저장해요. 창을 열 때마다 가린 판에서 시작해요. 가린 곳이 하나도 없는 그림 컷이 있으면 알려 주고, \'그 컷 보기\'로 골라 줘요.'],
      ['대사', '컷 메뉴에서 번역, 다듬기, 대사 초안, 그림 속 글자 번역을 해요. 창마다 예상 금액이 보여요.'],
      ['AI로 번역·다듬기', `말풍선이나 글자를 고르고 'AI로 번역·다듬기…'(${K('cut.aiText')})를 눌러요(속성 칸·우클릭 메뉴에도 있어요). 한국어·일본어·영어·중국어로, 자연스럽게, 더 짧게, 감정 더 살리기, 반말로, 존댓말로 중에 고르거나 직접 요청을 적으면, 같은 페이지의 다른 대사를 보고 후보 셋을 줘요. 누른 후보만 들어가요. 여럿을 골랐으면 미리 보고 모두 넣어요.`],
      ['그림 속 글자 번역', '컷과 스티커만 그린 그림을 보내서, 내가 놓은 말풍선에는 덮개가 생기지 않아요. 다시 하면 예전 덮개는 새것으로 바뀌고(글자가 없으면 예전 덮개만 지워져요, Ctrl+Z로 되돌려요), 긴 페이지는 나눠서 보내요. \'원문 보기\'로 덮개를 숨겨 원래 글자를 보고, \'번역 덮개 지우기\'로 한 번에 지워요. 용어집(\'원문 = 번역\')과 말투 메모는 모든 번역에 들어가요.'],
      ["대사 한꺼번에 넣기", "오른쪽 '대사 한꺼번에 넣기…'에 대사를 한 줄에 하나씩 붙여넣으면 줄마다 말풍선이 생겨요. '민수: 안녕', '민수 : 안녕', '[민수] 안녕'처럼 앞에 이름을 붙이면 이름은 빼고 대사만 들어가고, 말하는 사람마다 말풍선 모양·글꼴·글자색을 고를 수 있어요. '- 민수:'·'1. 민수:'·'**민수:**'처럼 AI가 쓴 꼴도 이름만 읽어요. 'N:'이나 '내레이션:'은 네모 해설 상자, 괄호로 감싼 대사와 '민수(속마음): …'·'(속마음) 민수: …'·'민수: (속마음) …'는 생각 말풍선이 돼요. 대사 없이 '[문이 열린다]'만 있는 줄은 해설 상자로 넣어요. 빈 줄이나 '---'를 넣으면 다음 컷으로 넘어가고, 없으면 컷마다 고르게 나눠요. '# 1화'·'1화'·'S#3' 같은 짧은 제목·회차 줄은 말풍선으로 넣지 않고 다음 컷으로 넘겨요(대사라면 미리 보기에서 그 줄의 '대사로 넣기'). 앞 대사에 빈 줄 없이 이어진 '씬 2'·'3화' 같은 줄은 대사로 넣고, 제목이면 '제목으로 빼기'를 눌러요. 덩어리가 컷보다 적으면 '빈 컷 없이 나눠 넣기'로 남는 컷에도 나눠 넣어요. 한 말풍선에 두 줄을 넣으려면 다음 줄을 띄어쓰기로 들여 써요(이름이 붙은 줄은 들여 써도 새 말풍선). 문장 속 쌍점(:) 앞이 이름으로 읽히면 미리 보기의 '이름 아니에요'를 누르거나 줄 앞에 말하는 사람 이름을 붙여요. 말하는 사람마다 꼬리 방향도 골라 두면 다음에도 기억해요. 대본 파일(.txt)은 '대본 파일 열기…'로 고르거나 창에 끌어다 놓아요. 창을 닫아도 적던 대본은 다음에 열 때 그대로 있고, 한 번에 150줄까지 넣고, 남은 줄은 알림의 '남은 줄 이어서 넣기'로 다음 페이지에 이어서 넣어요(다음 페이지가 없으면 같은 컷 모양으로 새로 만들어요). 일본 만화처럼 오른쪽부터 읽으면 '읽는 차례'를 '오른쪽부터'로 바꿔요. 넣기 전에 어느 컷에 어떤 대사가 들어가는지 미리 보여 주고, 마음에 안 들면 Ctrl+Z 한 번에 모두 빠져요."],
      ["언어마다 대사 (번역해도 원문은 그대로)", "'대사 번역…'으로 번역하면 원문(처음 쓴 대사)은 그대로 남고, 번역은 그 언어 칸에 따로 들어가요. 위쪽 줄이나 오른쪽의 '보는 언어'에서 원문·일본어·영어 등을 골라 보고, 그 언어로 보는 동안 고쳐 쓰면 그 언어의 대사만 바뀌어요. 아직 번역이 없는 대사는 원문을 빌려 보여 주고, 그 자리에서 고쳐 쓰면 번역이 돼요. 번역한 뒤에 원문을 고치면 그 번역은 '옛 번역'으로 따로 세고, '아직 번역이 없는 대사만'으로 다시 번역할 때 같이 옮겨요. 번역으로 커진 말풍선은 그 컷 안에서 겹치지 않게 자리를 잡아요(다른 언어로 보며 손으로 고쳐 쓴 것은 다 쓰고 나서). 다른 언어로 보며 말풍선을 옮기거나 크기·꼬리를 바꾸면 그 언어 자리만 바뀌고 원문은 그대로예요. 그림 속 글자 번역 덮개도 언어마다 따로 보관해요. 필요 없으면 '보는 언어'를 그 언어로 두고 '○○ 번역 지우기'를 눌러요."],
      ["언어별로 한꺼번에 내보내기", "오른쪽 '언어별로 한꺼번에 내보내기…'(또는 파일 메뉴)에서 내보낼 언어를 고르면, 언어마다 폴더를 따로 만들어 모든 페이지를 한 번에 저장해요. 폴더를 고를 수 없으면 ZIP 하나로 받아요. 번역이 없는 대사는 원문으로 나가요. 번역해서 말풍선이 겹치거나 컷 밖으로 나가는 곳이 있으면 창에서 먼저 알려 주고, '자리 다시 잡기'를 누르면 그 언어 말풍선만 겹치지 않는 가까운 자리로 옮겨요. 보통 '내보내기'는 지금 보는 언어로 저장해요."]]],
    ['영상 작업실', [
      ['장면', '보관함 그림을 두 번 누르거나 Enter·우클릭으로 넣으면 고른 장면 바로 뒤에, 고른 장면이 없으면 재생 막대에서 가까운 장면 경계에 들어가요. 아래 장면 줄로 끌어 놓으면 놓은 자리에 끼워져요. 넣은 장면은 골라 둬서 다음 것이 그 뒤에 이어 붙어요. 가운데에 끼워도 뒤의 글자·자막·소리 시각은 그대로예요. 장면마다 길이, 겹쳐 바뀜, 화면 움직임을 정해요.'],
      ['되돌리기', `${K('edit.undo')}는 영상 작업실에서 한 일만 되돌려요. 이미지 작업실 그림판에서 한 일(자동 흰칠 등)은 이 작업실에서 되돌아가지 않아요. 다른 작업실을 오가거나 거기서 되돌려도 영상 작업실의 다시 하기는 그대로 남아요.`],
      ['파일 넣기', `${K('video.open')}로, 또는 컴퓨터에서 끌어 놓아서 그림·영상·움짤·소리 파일을 바로 넣어요. 장면 줄에 놓으면 놓은 자리에 끼워 넣고, 소리는 놓은 시각의 소리 줄에 들어가요(미리 보기에 놓으면 재생 막대 자리에). 메뉴 영상의 맨 위에도 있어요.`],
      ['레이어', '시간 막대는 애프터 이펙트·프리미어처럼 레이어마다 한 줄이에요. 위 칸은 자막 → 얹은 글자·그림·영상(위 줄일수록 화면 앞) → 효과, 가운데는 장면 줄, 아래는 소리 줄이에요. 왼쪽 이름표의 눈은 숨기기(내보낼 때도 빠져요), 스피커는 소리 끄기, 자물쇠는 잠그기(실수로 옮기거나 미리 보기에서 집히지 않게)예요. 얹은 것의 이름표를 위아래로 끌거나 Ctrl+]·Ctrl+[(Shift와 함께면 맨 앞·맨 뒤)로 앞뒤 순서를 바꿔요. 이름표를 두 번 누르면 이름을 바꿔요. 미리 보기와 시간 막대 사이 손잡이를 끌면 시간 막대 높이가 바뀌어요.'],
      ['보관함의 영상·소리', '영상(MP4·WebM·MOV)과 소리(MP3·WAV·M4A) 파일도 보관함에 넣어 둬요. 영상 작업실에서 두 번 누르거나 장면 줄·소리 줄로 끌어 놓으면 영상은 클립으로, 소리는 놓은 시각의 소리 줄로 들어가요. 우클릭의 \'지금 시각에 위 레이어로 얹기\'는 영상을 장면 위 레이어로 얹어요.'],
      ['시간 막대', '장면을 누르면 고르면서 누른 자리로 가요. 장면을 끌면 순서가, 장면 경계를 끌면 길이가 바뀌어요(재생 막대에 붙어요. Alt를 누르면 안 붙어요). 위 눈금을 누르거나 끌면 그 시각으로 가요. Ctrl+휠이나 -·+로 크게·작게, \\로 전체를 봐요.'],
      ['재생', 'Space 재생·멈춤, ←·→ 한 장씩(Shift와 함께면 5장), ↑·↓ 앞뒤 장면 경계, Home·End 처음·끝. J·K·L은 거꾸로·멈춤·빨리 감기예요(또 누르면 더 빨라져요).'],
      ['장면 다루기', `${K('video.selectAll')} 모두 고르기, Esc 고르기 풀기, ${K('video.dup')} 복제, ${K('video.split')} 재생 막대 자리에서 나누기(Ctrl+K는 명령 찾기예요), Delete 지우기, ${K('video.addText')} 글자 얹기. 장면을 오른쪽 단추로 누르면 '누른 자리에서 나누기'도 있어요. 나누거나 복제해도 움직임이 끊기지 않고 따로 고쳐져요.`],
      ['여러 장면 한꺼번에', '장면을 여러 개 고르면 오른쪽 칸에서 빠르기(0.5~3배), 거꾸로, 부메랑, 반으로 솎기, 효과 없이를 한 번에 해요. 움짤·영상에서 나온 장면은 \'같은 움짤 장면 모두 고르기\'로 한꺼번에 골라요.'],
      ['Delete', '장면 줄이나 미리 보기에서 고른 것을 지워요. 보관함 그림을 누른 채 Delete를 누르면 보관함에서 빼기예요.'],
      ['미리 보기에서 고치기', '글자·그림·자막을 누르면 골라져요. 끌면 옮겨지고(가운데에 붙어요, Alt를 누르면 안 붙어요), 모서리를 끌거나 휠을 굴리면 크기, 위쪽 동그라미를 끌면 돌아가요(Shift를 누르면 15°씩). 글자를 두 번 누르면 바로 고쳐 적어요. 자막은 위아래로 끌면 자리가 바뀌어요.'],
      ['글자 옮기기', '미리 보기에서 고른 글자·얹는 그림은 보이는 동안 화살표로 조금씩, Shift와 함께면 크게 옮겨요. 움직임 점이 있으면 지금 시각의 점이 옮겨져요. 고른 것이 없거나 지금 안 보이면 ←·→는 한 장씩, ↑·↓는 장면 경계로 가요.'],
      ['장면 그림 자리', '미리 보기의 빈 곳을 누르면 지금 장면이 골라지고, 끌면 그림이 옮겨져요. 모서리·휠로 크기, 동그라미로 돌리기. 오른쪽 칸 \'그림 자리\'에서 좌우 뒤집기·진하기, 가운데로·원래대로·모든 장면에 같게. 오른쪽 단추 메뉴의 \'여기에 글자 얹기\'는 누른 자리에 글자를 놓아요.'],
      ['둘째 줄 막대', '자막·글자·효과·소리 막대를 누르면 그것만 오른쪽 칸에 보여요. 가운데를 끌면 시각이, 양 끝을 끌면 길이가 바뀌어요(재생 막대·장면 경계·다른 막대 끝에 붙어요). 소리 막대의 왼쪽 끝을 끌면 소리 시작 자리도 같이 밀려요. 두 번 누르면 글자를 고쳐 적어요. 고른 것은 Ctrl+D 복제, Delete 지우기, Esc 풀기.'],
      ['자막·소리·얹는 그림', '오른쪽 칸에서 넣어요. 넣으면 바로 적을 수 있고, 다 적으면 Esc를 눌러요. 움직임 점으로 시간에 따라 바뀌게 할 수 있어요.'],
      ['글자 꾸미기', '글자 크기는 영상 짧은 쪽에 견준 글자 높이 %라서 글자 수가 늘어도 같은 크기예요. 글꼴·굵게·테두리·후광·뒤에 상자를 고르고, \'빠른 꾸미기 ' + TPRE.length + '가지\'(예능 자막, 네온 사인, 타자기…)는 한 번 누르면 모양과 움직임이 바뀌고 그 부분을 재생해 보여 줘요. 메뉴 영상 > 꾸민 글자 얹기도 있어요.'],
      ['내 꾸밈', "글자를 꾸민 뒤 오른쪽 칸 내 꾸밈의 '지금 모양 저장…'(또는 아래 둘째 줄 막대 우클릭)으로 이름을 붙여 두면, 다른 글자·다른 작업에서 누르기 한 번으로 같은 모양이 돼요. 글·크기·자리는 그대로예요. 작업에 넣은 글꼴 파일을 썼으면 그 글꼴 파일도 따라가요. 꾸민 글자 얹기 창에도 나와요."],
      ['움직임 점', '점마다 \'이어지는 방식\'(부드럽게·일정하게·점점 빠르게·점점 느리게·뚝 끊어서)을 골라요. 점이 있을 때 미리 보기에서 끌면 그 시각의 점이 바뀌어요(없으면 새로 생겨요). 회전도 점으로 바꿀 수 있어요.'],
      ['자막', '크기·글꼴·색·테두리·뒤에 상자를 바꿔요. \'장면마다 자막\'은 장면마다 한 줄씩 만들어요(아주 짧은 장면이 이어지면 하나로 묶어요). \'SRT 불러오기\'·\'SRT로 저장\'으로 자막 파일을 주고받아요.'],
      ['소리', '\'소리가 짧으면 되풀이\'를 켜면 영상 끝까지(또는 막대 오른쪽 끝을 끈 데까지) 되풀이해요. \'전체 길이에 깔기\'는 처음부터 끝까지 깔고, 짧으면 되풀이를 켜요.'],
      ['장면 넘김', '장면 사이 ◇를 누르면(키보드 Enter도 돼요) 넘김 고르기 창이 떠요. 칸마다 앞뒤 장면으로 보여 주고(마우스를 올리면 움직여요), 한글 이름으로 찾아요(예: 밀기, 하트). 누르면 바로 들어가고 위에서 크게 봐요. 옆으로 밀기·위로 밀기·번쩍도 있어요. \'모든 장면 사이에 같게\', \'넘김 없애기\'도 있어요. 새 장면은 서서히 0.4초로 넘어오고, 영상 설정의 \'새 장면 넘김\'에서 바꿔요.'],
      ['소리 다듬기', `소리 막대를 고르면 오른쪽 칸에서 '점점 크게'·'점점 작게'로 서서히 커지고 작아지게 할 수 있어요. 막대에 세모로 보여요. '이 소리 끄기'는 지우지 않고 잠깐 꺼요. 영상 장면은 '이 장면 소리 끄기'(${K('video.muteScene')})로 그 장면 소리만 끄고, 영상 설정의 '전체 소리'로 모든 소리 크기를 한꺼번에 바꿔요.`],
      ['박자에 장면 맞추기', `음악을 넣고 '박자 찾기'를 누르면 소리 막대에 박자 눈금이 생겨요. '박자에 장면 맞추기…'(${K('video.beatSync')})는 장면이 바뀌는 때를 가장 가까운 박자로 옮겨요. 고른 장면만 또는 모든 장면, 박자마다 또는 2·4박자마다 맞출 수 있어요.`],
      ['자동 자막', "'자동 자막…'(자막·글자 메뉴 › 더 얹기·자막, 또는 오른쪽 AI 칸)은 넣은 소리의 말을 받아쓰기 전용 모델(Gemini Transcribe 1)이 낱말마다 시각을 붙여 받아 적고, 말하는 때에 맞춰 자막으로 나눠 넣어요. 말이 잠깐 쉬거나 말하는 사람이 바뀌면 자막을 나누고, 한 자막은 두 줄까지예요. 이 모델을 쓸 수 없으면 예전 방식(글 모델이 받아 적기)으로 스스로 바꾸고, 끝나면 어느 쪽으로 했는지 알려 드려요. 소리 1분에 5원쯤이에요. 소리 하나만 고르거나 영상 전체 소리의 한 구간만 들을 수 있고, 다른 언어로 번역해서 넣을 수도 있어요. 소리만 보내고 화면은 보내지 않아요. 제미나이 키가 있어야 해요."],
      ['장면 색 보정', `장면을 고르면 오른쪽 '색 보정'에서 밝기·대비·채도·색온도를 바꾸거나 프리셋과 필터 파일(.cube)을 입힐 수 있어요. 마음에 드는 보정은 ${K('video.adjCopy')}로 복사해 다른 장면에 ${K('video.adjPaste')}로 붙이거나 '보정을 모든 장면에 같게'로 한 번에 맞춰요.`],
      ['서서히 바뀌는 빠르기', "영상·움짤 장면은 '서서히 바뀌는 빠르기'로 점점 빠르게·느리게 만들 수 있고, 장면 길이는 저절로 맞춰져요. 그 영상의 소리도 함께 빨라지고 느려져요(높낮이도 바뀌어요)."],
      ['영상 위에 영상·섞는 법', "'영상 얹기'로 영상 위에 영상을 올려요. 얹은 그림·영상은 '섞는 법'(곱하기·스크린·더하기)과 '가리기'(동그라미·부드러운 가장자리)로 빛·먼지·필름 느낌을 겹칠 수 있어요. 얹은 영상의 소리도 함께 나오고, 줄 이름표의 스피커 단추로 꺼요."],
      ['효과', '오른쪽 칸 \'효과 넣기…\'에서 그림 단추로 골라요. 빠른 묶음 12가지(눈 오는 밤, 충격, 회상…)는 여러 효과를 한 번에 넣어요. 카메라 화면은 이름·시작 시간·날짜(처음엔 오늘)·격자·레터박스, 날리는 것은 크기, 번쩍·줌 펀치·색 반전은 \'N초마다 되풀이\'를 바꿔요.'],
      ['움직임 장면', '캐릭터 움직임과 입체 움짤은 고른 장면 바로 뒤에 장면 한 칸으로 들어가요(장 그림은 보관함에 쌓이지 않아요). 끝을 끌어 늘이면 되풀이해요. \'캐릭터 움직이기로 고치기\'로 이어서 고치면 그 자리가 바뀌어요. 보통 그림 장면도 \'캐릭터 움직이기…\'로 움직일 수 있어요. \'한 장씩 풀기\'와 \'한 장면으로 묶기\'(움짤 장들)로 오가요.'],
      ['컷·그림판을 장면으로', "메뉴 영상 > 컷 작업실 페이지를 장면으로 넣기(컷 작업실에서는 컷 메뉴의 '영상 작업실로 보내기'나 우클릭의 '영상 장면으로 보내기…'도 같아요)에서 고른 것만·컷마다 장면 하나·지금 페이지·모든 페이지를 골라요. 말풍선·글자까지 보이는 그대로 들어가요. 이미지 작업실 그림판은 우클릭이나 레이어 메뉴의 '컷·영상 작업실로 보내기 ▸ 그림판을 영상 작업실 장면으로 보내기'로 넣어요."],
      ['움짤 불러오기', 'GIF·WebP는 장마다 머무는 시간을 그대로 지켜요. 한 장짜리 그림은 보통 장면 하나로 들어가요.'],
      ['영상을 한 장씩 풀기', '메뉴 영상 > 종류별로 불러오기 > 영상을 한 장씩 장면으로 풀어 불러오기에서 구간(위 영상을 멈추고 \'지금 자리\'), 초당 장 수, 크기를 고르면 몇 장이 되는지 보여요(한 번에 900장까지). 넣은 영상 클립은 오른쪽 단추 > \'이 영상 장면을 한 장씩 풀기\'로 그 구간만 풀어요(소리는 소리 줄로 옮겨요). 풀어 낸 장은 보관함에 쌓이지 않아요.'],
      ['영상 크기', '처음 넣은 장면의 비율에 긴 쪽 1080으로 정해져요(작은 그림이나 움짤이 먼저 들어와도 영상이 작아지지 않고, 큰 영상 클립은 1920까지 그대로). 오른쪽 칸 \'크기\'에서 세로 4:5, 첫 장면 비율(긴 쪽 720~1920), \'직접 넣기…\'도 골라요.'],
      ['AI 중간 장면', '2·4·8배로 사이에 장을 그려 넣어요. \'느리게\'를 고르면 늘어난 만큼 슬로모션이 돼요. 그림이 확 바뀌는 곳은 건너뛰고(켜면 이어요), 영상 클립 장면도 이을 수 있어요. 도는 동안에는 되돌리기를 쉬고(아주 오래 걸려도 끝까지 들어가요), 멈추면 다 그린 사이만 넣어요. 그린 장은 끝에 한꺼번에 들어가서, 도는 동안 글자를 얹었어도 되돌리기 한 번에 중간 장면만 빠져요. 도는 동안 내보내려 하면 먼저 물어봐요.'],
      ['AI 영상으로 바꾸기', '장면을 오른쪽 단추로 누르고 \'AI 영상으로 바꾸기…\'를 고르면, 그 그림을 첫 장면으로 제미나이가 영상을 만들어요. 다 되면 그 장면이 영상으로 바뀌어요.'],
      ['앞뒤 장면 잇기', "그림 장면을 고르고(또는 붙어 있는 두 그림 장면을 고르고) 오른쪽 단추 메뉴의 '앞뒤 장면 잇기… (AI 영상)'을 누르면, 앞 장면 그림에서 시작해 뒤 장면 그림에서 끝나는 영상(10초까지)을 만들어요. 다 되면 두 장면 사이에 넣거나 앞 장면을 바꿔요. 되돌리기로 돌아가요."],
      ['내보내기', `${K('video.export')}(Ctrl+M도 돼요). MP4, GIF, WebP로 저장해요. 파일 이름은 작업 이름으로 시작하고, 바꾸면 이 영상에 기억해요.`],
      ['움짤 내보내기', 'GIF·WebP는 안 움직이는 곳을 한 장으로 합쳐서 가벼워요. 내보내기 창에서 크기(움짤은 긴 쪽 800 추천), 초당 장 수, 색 수, 색 경계 부드럽게, 화질을 골라요. \'용량 맞추기\'에 MB를 적으면 넘을 때 줄여서 다시 만들고, \'예상 용량 보기\'로 미리 재요. 고른 것은 형식마다 기억해요.'],
      ['메뉴', `영상 메뉴에서 ▸가 붙은 줄은 옆으로 펼치는 작은 메뉴예요: '종류별로 불러오기'(영상·움짤·한 장씩 풀기·소리 파일), '더 얹기·자막', '재생 막대 옮기기', '장면 더'. 마우스를 올리거나 →로 열고, ←나 Esc로 닫아요. 모든 명령은 명령 찾기(${K('view.palette')})에도 있어요.`],
      ["MV 꾸미기 모음", "프레임 연출, 빠른 꾸미기, 내 꾸밈, MV 프리셋, 공간 카메라, 색감·화면 장식, 효과(눈·하트·빛 같은 화면 효과)를 한 창에서 찾아 골라요. 메뉴 자막·글자 > MV 꾸미기 모음…이나, 오른쪽 칸의 빠른 꾸미기·내 꾸밈·MV 프리셋·MV 공간 카메라에 있는 'MV 꾸미기 모음…' 단추로 열어요. '연출 둘러보기…'나 '꾸민 글자 얹기…'를 눌러도 이 창이 맞는 묶음으로 열려요. 위 찾기 칸에 이름이나 느낌(예: 튀어나오기, 띠, 네온, 카메라)을 넣으면 모든 묶음에서 찾아요. 초성만 넣어도 돼요(예: ㅌㅌ)."],
      ["MV 꾸미기 모음: 미리 보기와 즐겨찾기", "칸에 마우스를 올리면 움직임을 보여 주고, 오른쪽 큰 화면은 실제 장면 위의 모습이에요. 칸 오른쪽 위의 ☆를 누르면 ★ 즐겨찾기에 모이고, 최근에 고른 것은 '최근'에 모여요. 둘 다 다시 켜도 남아 있어요. 오른쪽 '넣을 곳'에서 고른 글자·그림에 넣을지, 지금 시각에 새 글자로 얹을지 골라요. MV 프리셋, 카메라, 색은 지금 장면에 들어가고, MV 프리셋을 누르면 바꿀 항목만 고르는 창이 열려요. 고르면 바로 들어가고, 하나마다 Ctrl+Z 한 번으로 되돌려요."]]],
    ['캐릭터 작업실', [
      ['차례', '① 뼈대 맞추기 → ② 부위 나누기 → ③ 움직임 만들기. 다 되면 영상 작업실로 보내거나 파일로 내보내요.'],
      ['캐릭터 자세', '이 자세를 그림으로를 누르면 움직인 레이어 바로 위에 같은 자리와 크기로 올라가요. 움직일 그림은 가림막, 뒤집기, 보정이 들어간 보이는 그대로예요.']]],
    ['일괄 처리 작업실', [
      ['대상', '보관함 전체, 폴더 하나, 보관함에서 고른 그림(고른 차례대로) 가운데 골라요. 보관함의 그림이나 폴더를 우클릭해 \'일괄 처리…\'를 눌러도 돼요.'],
      ['할 일', '지금 그림판에서 한 일 따라 하기, 자동 흰칠, 배경 지우기, 선화, 화질 키우기, 크기(긴 쪽·폭·높이·배율). 웹툰 올리는 곳의 폭 690, 720, 800에 맞출 수 있어요.'],
      ['하는 차례', '따라 하기 → 자동 흰칠 찾기 → 배경 지우기 → 선화 → 화질 키우기 → 크기 → 흰칠 얹기 차례로 해요. 흰칠은 원래 그림에서 찾고 맨 끝에 다 된 크기에 맞춰 얹어서, 선화를 따거나 크기를 바꿔도 제자리에 있어요. 배경을 지웠으면 인물 밖으로 나간 흰칠은 자르고, 인물 가장자리처럼 반쯤 비치는 곳도 흰칠 색으로 덮어서 흰칠 아래 그림이 비쳐 보이지 않아요.'],
      ['선화', "'선화'에서 흰 바탕 선화, 투명 바탕 선만, 그림 위에 선 얹기 가운데 골라요. 선 종류(가는 선·굵은 선)와 진하기는 선화 창과 같아요. '미리 보기…'를 누르면 첫 그림으로 선화 창이 열려요. 보면서 정한 뒤 '이대로 쓰기'를 누르면 일괄 처리 설정이 그 값으로 바뀌어요."],
      ['저장', '형식(PNG·JPG·WebP)과 화질, NAI 정보 지우기·남기기(처음엔 지우기), 이름 규칙({폴더}_{번호:03} 같은 것)을 골라요. 결과는 파일(ZIP이나 폴더)로 저장하거나 보관함의 새 폴더에 원래 폴더 모양 그대로 넣어요. 보관함에 넣은 것은 되돌리기로 뺄 수 있어요.'],
      ['NAI 정보', '지우기를 고르면 글자 칸뿐 아니라 투명도에 숨은 정보까지 지워서, 올려도 프롬프트가 남지 않아요. 남기기는 PNG로 저장할 때 글자 칸까지 남아요.'],
      ['자동 흰칠 확인', '\'저장하기 전에 한 장씩 확인하기\'를 켜고 확인하는 곳을 \'확인 창에서\'로 두면 모두 찾은 뒤 확인 창이 떠요. 왼쪽에서 그림을 고르고 붓으로 더 칠하거나(B) 지워요(E). 굵기는 [ ]나 휠, ←/→로 넘기고, Ctrl+Z로 되돌려요. 못 찾은 그림은 따로 표시돼요.'],
      ['그림판으로 열어서 검토하기', "확인하는 곳을 '그림판으로 열어서 검토하기'로 고르면 그림마다 그림판을 열고 흰칠을 얹어요(한 번에 30장까지). 이미지 작업실의 검토 줄에서 보고 고친 뒤 '모두 확인했어요 → 일괄 처리 마저 하기'(파일 메뉴에도 있어요)를 누르면 나머지 일(배경 지우기·선화·화질·크기·형식·이름·받을 곳)을 해요. 그림판에서 고친 것(글자·보정 등)도 함께 들어가요. 다시 열어도 검토 중인 일괄 처리는 이어져요."],
      ['내 방법', '설정을 이름 붙여 저장해 두고 위쪽 \'내 방법\'에서 골라 다시 써요. 따라 하기를 켠 방법은 그 그림판도 함께 담아 두어서, 그림판을 지우거나 다른 작업에서도 그대로 따라 해요. \'열어 보기\'로 그 그림판을 다시 고칠 수 있어요. 방법은 이 컴퓨터에 남고, 작업 백업에는 들어가지 않아요.'],
      ['시작과 멈추기', `${K('batch.run')}나 아래 단추로 시작해요. 도는 동안 단추가 '멈추기'로 바뀌고, 멈추면 처리한 것만 저장할지 물어봐요.`],
      ["보정", "'보정'을 켜면 모든 그림에 밝기·대비·채도·색온도를 똑같이 바꿔요. 이미지 작업실의 보정 프리셋이나 필터 파일(.cube)도 골라서 세기를 정할 수 있어요. 크기를 맞춘 뒤에 입히고, 흰칠은 그 위에 얹어서 하얀 그대로예요. 위쪽 미리 보기에서 처리할 첫 그림에 입힌 모습을 바로 볼 수 있어요."],
      ["워터마크", "'워터마크'를 켜면 모든 그림에 글자(예: @내닉네임)나 로고 그림을 얹어요. 글자는 글꼴·굵기·크기·색·테두리를 고르고, 그림은 보관함에서 고르거나 파일에서 넣어요. 진하기, 아홉 자리 중 놓을 곳, 여백을 정하거나 '바둑판'으로 그림 전체에 비스듬히 여러 번 얹을 수 있어요. 크기와 여백은 그림의 짧은 쪽에 견준 비율이라 그림 크기가 달라도 똑같아 보여요. 흰칠까지 다 한 뒤 맨 위에 얹어요."],
      ["용량 맞추기", "'저장' 칸의 '용량 맞추기'를 켜고 MB를 적으면, 모든 그림을 그 용량 안으로 맞춰 저장해요(화질 → 크기 차례로 줄여요). PNG로 나갈 수 있을 때는 넘을 때 할 일(크기 줄이기 / WebP로 / JPG로)도 골라요. 이미 작은 그림은 손대지 않고 그대로 둬요. 끝나면 가장 큰 파일의 용량과 화질·크기·형식을 바꾼 장수를 알려 줘요. WebP로 저장할 때 긴 쪽이 16383px보다 긴 그림은 잘린 채 만들지 않고 오류 기록에 남겨요. 보정·워터마크·용량 맞추기도 '내 방법'에 함께 담겨요."]]],
    ['AI 도구', [
      ['어디에 있나요', '오른쪽 AI 칸에 배경 지우기, 화질 키우기, AI로 지우기, 자동 흰칠, 선화 추출, 거리에 따라 흐리게, 입체 움짤, 제미나이가 있어요. 그림 AI는 이 컴퓨터 안에서 처리하고, 제미나이만 그 서버로 보내요.'],
      ['AI 작업', 'AI 도구가 도는 동안 아래 상태 줄에 하는 일과 진행이 보여요. 누르면 AI 작업 패널이 열리고, 옆의 멈추기로 바로 멈춰요. 실패하거나 멈춘 일은 패널에서 다시 하기를 눌러요. 그림을 바꾸는 AI 일이 도는 동안은 되돌리기를 쉬어요(끝난 결과가 사라진 레이어에 들어가지 않게). 되돌리기가 안 되면 상태 줄에서 무엇이 도는지 봐요.'],
      ['AI 작업 겹쳐 돌리기', '같은 레이어에 배경 지우기와 화질 키우기처럼 그림을 바꾸는 AI 일을 겹쳐 돌리면, 나중에 끝난 일은 먼저 바뀐 그림을 덮어쓰지 않아요. AI 작업 패널에서 다시 하기를 누르면 바뀐 그림으로 다시 해요.'],
      ['처리 장치', '설정 > AI 팩에서 자동(그래픽카드 먼저)이나 CPU만을 골라요. 결과가 이상하거나 멈추면 CPU만으로 바꿔 보세요. 그래픽카드 준비가 멈추면 알아서 CPU로 바꿔 다시 해요.'],
      ['AI 메모리', 'AI 일이 다 끝나고 1분 반 동안 새 일이 없거나 다른 작업으로 바꾸면, 올려 둔 AI 모델을 메모리에서 내려요(여러 AI 도구를 쓰면 몇 GB까지 차거든요). 다음 AI 일은 모델을 다시 올리느라 몇 초 더 걸려요. 바로 비우려면 AI 칸의 \'AI 메모리 비우기\'를 눌러요.'],
      ['AI 팩 넣기 (HTML판)', '팩 넣기 창에서 파일 이름을 누르면 그 파일만 바로 받아져요. 받은 파일은 창에 끌어다 놓아 넣어요. 설정 > AI 팩에서 팩마다 넣기를 눌러도 돼요.'],
      ['AI 결과 레이어', '자동 흰칠, 선화, 거리 흐림 결과는 원래 레이어와 같은 자리에 새 레이어로 올라가요. 크기, 돌리기, 뒤집기까지 같아요. 원래 그림을 옮기거나 뒤집으면 함께 따라가고, 결과를 끌어도 원래 그림이 같이 와요. 따로 움직이려면 레이어 메뉴의 원래 레이어와 함께 움직이기를 꺼요. 같은 일을 다시 하면 그 레이어를 새 결과로 바꿔요.'],
      ['자동 흰칠', `${K('ai.censor')}. 가릴 곳을 찾아 모양대로 가려요. 자동 흰칠 설정의 '찾을 그림'에서 보이는 그대로(그림판 전체: 다른 레이어·글자까지 합친 그림)와 고른 레이어만 가운데 골라요(처음엔 보이는 그대로). 찾은 흰칠은 바탕 그림에 이어져서 옮기거나 뒤집으면 따라가요. 컷 작업실에서는 고른 컷(없으면 이 페이지의 컷)을 가리고(${K('cut.censor')}), 일괄 처리 작업실에서는 여러 장을 한 번에 하고 저장하기 전에 한 장씩 확인해요.`],
      ['흰칠과 다른 AI', '흰칠한 뒤에 딴 선화는 흰칠 아래에 들어가서 가린 곳이 다시 보이지 않아요. 인물과 배경 나누기·사람별로 나누기를 하면 자동 흰칠이 인물 레이어에 이어져서, 인물을 옮기면 흰칠도 따라가요.'],
      ['글자 레이어와 AI', '글자 레이어를 고른 채 배경 지우기·화질 키우기·선화 같은 AI 그림 도구를 쓰면 글자가 아니라 그 아래 그림에 해요. 선화 같은 AI 결과 레이어보다 원래 그림을 먼저 골라요. 글자만 있는 그림판에서는 꺼져요.'],
      ['화질 키우기', '그림판을 다 덮는 바탕 그림의 화질을 키우면 그림판도 같은 배율로 커져서, 내보내는 그림이 실제로 커져요. 작은 레이어는 그 레이어 그림만 또렷해지고 보이는 크기는 그대로예요.'],
      ['선화 추출', 'AI > 선화 추출… 창에서 가는 선이나 굵은 선, 진하기, 넣는 방식(선화 레이어로, 그림을 선화로)을 미리 보며 골라요. 고른 것은 다음에도 그대로예요.'],
      ['거리에 따라 흐리게', 'AI > 거리에 따라 흐리게… 창에서 그림을 누르면 그곳에 초점을 맞춰요. 흐림 세기, 초점 폭, 인물 초점, 가까운 것도 흐리게를 고르고 거리 지도로 확인해요. 결과는 원래 크기 그대로 새 레이어로 들어가요.'],
      ['입체 움짤', '기본은 보이는 그대로(흰칠, 글자, 보정 포함) 움직여요. 창의 그림 칸에서 고른 레이어만으로 바꿀 수 있어요. 크기(긴 쪽 360~1080, 그림보다 크게는 안 돼요)를 골라요. 처음에는 미리 보기 크기예요. 영상 작업실에는 고른 장면 바로 뒤에 움직임 장면 한 칸으로 들어가요.'],
      ['컷 그림 고치기', `컷 작업실에서 컷을 고르고 ${K('ai.cutEdit')}를 누르면 그 컷 그림이 이미지 작업실 그림판으로 열려요. 다 고치면 ${K('ai.toCut')}로 컷으로 돌려보내요. 자세한 것은 컷 작업실의 '이미지 작업실에서 고치기'를 봐요.`],
      ['윤곽 따서 가리기', '가리기 붓의 끌어서 윤곽 따기는 같은 그림이면 그림을 다시 읽지 않아서, 여러 곳을 연달아 끌면 두 번째부터 바로 가려져요.'],
      ['내 흰칠 모델', "설정 > AI 팩 > 내 흰칠 모델의 '내 모델 넣기… (여러 개 한 번에)'에서 찾기·빠른 모양·정밀 모양 모델 파일을 한 번에 골라 넣어요. 자리는 알아서 정하고, 헷갈리면 물어봐요. 넣은 모델은 다시 켜도 그대로 남고 모든 작업 백업·자동 백업에도 들어가요. 켤 때 기록이 사라진 것을 보면 스스로 되살려요. 모델을 불러오지 못하면 기본 모델로 바꾸는 곳을 알려 드려요. 파일이 깨졌거나 없어졌을 때만 다시 넣으면 돼요."]]],
    ['흰칠 모델 직접 가르치기', [
      ['무엇인가요', '자동 흰칠이 자꾸 놓치거나 모양을 삐뚤게 칠하면, 내가 고친 흰칠로 자동 흰칠 모델을 더 가르쳐서 내 그림에 맞춰요. 그림은 내 컴퓨터(또는 내 코랩) 안에서만 써요. NVIDIA 그래픽카드(GTX 1650 4GB 정도면 돼요)가 있으면 내 컴퓨터에서, 없으면 구글 코랩(무료)에서 가르쳐요.'],
      ['1. 흰칠을 고치고 확인 끝', `여러 장을 자동 흰칠한 뒤(${K('ai.censorAll')}) 검토 줄에서 넘기며 놓친 곳은 칠하기(B), 넘친 곳은 지우기(E)로 고치고 Enter(확인 끝)를 눌러요. 확인 끝을 누른 그림판이 정답이 돼요. 흰칠할 곳이 없는 그림도 확인 끝을 눌러 두면 '여기는 찾지 마' 자료가 돼요.`],
      ['2. 학습 자료 내보내기', "AI 칸 > 자동 흰칠 더 > '흰칠 모델 가르칠 자료 내보내기…'(명령 찾기에서 '학습')를 눌러요. 확인 끝난 그림판만 넣는 게 좋아요. 가리기 붓으로 직접 칠한 흰칠은 어느 부위인지 몰라서 창에서 고른 부위(처음엔 성기(남))로 넣어요. 자동 흰칠이 찾은 곳은 찾은 부위 그대로예요. ZIP으로 받기를 누르면 학습 도구까지 든 ZIP이 만들어져요."],
      ['3. 풀고 두 번 누르기', "ZIP을 풀어 '포테흰칠학습' 폴더를 넉넉한 곳(예: D 드라이브)에 두고 학습하기.bat을 두 번 눌러요. 파이썬이 없으면 받는 곳이 열려요: Python 3.12의 Windows installer (64-bit)를 받아, 설치 첫 화면 아래 'Add python.exe to PATH'를 꼭 체크하고 설치한 뒤 다시 눌러요. 처음에는 학습 도구(약 3GB)를 받느라 10~30분 걸려요."],
      ['4. 무엇을 가르칠지 고르기', '창에서 번호를 눌러요. 1 찾기 모델(놓치는 곳 줄이기), 2 빠른 모양 모델(삐뚤삐뚤한 모양 바로잡기), 3 둘 다(추천). GTX 1650이면 그림 100장에 모델 하나당 30분~1시간쯤 걸려요. 중간에 닫아도 다시 누르면 이어서 해요. 다 되면 결과 폴더가 열리고, 결과-요약.txt에 가르치기 전과 뒤의 점수가 있어요.'],
      ['5. 내 흰칠 모델 넣기', "설정 > AI 팩 > 내 흰칠 모델 > '내 모델 넣기…'에서 결과 폴더의 내-찾기-모델.onnx, 내-모양-모델-빠르게.onnx를 한꺼번에 골라 넣어요. 넣을 때 한 번 돌려 보고 맞는 모델인지 확인해요. 넣으면 바로 켜지고, '기본 / 내 모델'로 언제든 바꾸거나 지워요."],
      ['6. 견줘 보기', "AI 칸 > 자동 흰칠 더 > '기본 모델과 비교하기'로 지금 그림판을 다른 쪽 모델로 찾아 나란히 봐요(그림판은 바뀌지 않아요). 내 모델이 못하면 기본 모델로 돌려요."],
      ['자료 더하기', "다음에 또 내보내면 새 ZIP 속 data-로 시작하는 폴더만 처음 '포테흰칠학습' 폴더 안에 넣고 학습하기.bat을 다시 눌러요. 자료를 모두 합쳐 가르쳐요. 설치판에서는 내보내기 창의 '폴더에 넣기…'로 그 폴더를 고르면 바로 더해져요. 같은 그림을 다시 내보내면 나중 것만 써요."],
      ['코랩에서', "그래픽카드가 없거나 정밀 모양 모델(큰 모델)을 가르치려면 ZIP 속 코랩에서-학습하기.ipynb를 구글 코랩에서 열어요. 런타임 유형을 T4 GPU로 바꾸고 칸을 위에서부터 차례로 켜면, 학습 자료 ZIP을 올리고 가르친 뒤 결과 ZIP을 내려받아요."],
      ['잘 배우려면', '그림이 많을수록 좋아요(100장 넘게 추천). 틀린 흰칠을 정답으로 넣으면 틀리게 배우니, 확인 끝을 누른 그림판만 넣어요. 흰칠을 넉넉하게 칠하면 모델도 넉넉하게 칠하는 법을 배워요.']]],
    ['Training Studio (학습 데이터 만들기)', [
      ['무엇인가요', "캐릭터 움직이기의 AI(사람 찾기, 관절 점 찾기, 윤곽 따기)가 내 그림에서 틀린 곳을 직접 고쳐 '정답'으로 모아 두는 곳이에요. 모은 정답으로 AI를 내 그림에 맞게 더 가르치고(학습 자료 ZIP에 든 학습 도구), 가르친 모델을 넣어 쓰고, 정말 나아졌는지 기본 모델과 견줘 봐요."],
      ['시작하기', "캐릭터 작업실에서 레이어 줄의 '정답 고치기'를 눌러요. AI가 캐릭터 움직이기와 똑같이 그림을 한 번 살펴보고, 처음 낸 값(사람 마스크, 관절 점 133개, 눈 상자)을 저장한 뒤 정답 고치기 창이 열려요. 같은 그림을 다시 누르면 있던 샘플을 열어요. 모은 샘플은 '학습 데이터 모음…'에서 다시 열거나 지워요."],
      ['AI 값과 정답은 따로', "AI가 처음 낸 값은 그대로 두고, 고친 것은 따로 저장해요. 위쪽 'AI 처음 값 | 고친 값 | 차이'로 바꿔 봐요. 차이에서 빨강은 AI에만 있는 곳, 초록은 정답에만 있는 곳이에요(D). 고치는 것은 '고친 값'에서만 돼요."],
      ['사람 탭 (1)', "사람마다 보이는 곳을 칠해요. 붓(B)·지우개(E)·눌러서 고르기(C, AI가 누른 곳의 윤곽을 잡아요. Alt를 누른 채 누르면 빼기). Alt를 누른 채 칠하면 반대로 돼요. 크기는 [ ]. 한 화소는 한 사람만 가져요. 사람 더하기·지우기·합치기도 여기서 해요. '가려진 부분 칠하기'는 가려져 안 보이는 몸까지 그린 전체 모양이에요. 모양을 확실히 알 때만 '모양을 확실히 알아요'를 체크해요. 짐작은 정답으로 쓰지 않아요."],
      ['부위 탭 (2)', "고른 사람을 머리카락, 머리, 목, 몸통, 위팔·아래팔·손, 허벅지·정강이·발, 따로 흔들리는 옷, 꼬리, 날개, 소품 20가지로 나눠 칠해요. 숫자 1~9, 0으로 앞 10가지, Shift와 함께 누르면 뒤 10가지를 골라요(이 탭에서는 탭 바꾸기가 Alt+숫자예요). 칠한 곳은 그 사람 안으로만 들어가요. '빈 곳 보기'로 아직 부위가 없는 곳을 찾아요."],
      ['관절 탭 (3)', "점을 끌어 옮겨요. 파랑은 캐릭터의 왼쪽(그림에서는 보통 오른쪽), 주황은 오른쪽이에요. Tab / Shift+Tab으로 다음·이전 점, V로 보임 → 가려짐(자리 확실) → 가려짐(짐작) → 정답 없음을 돌려요. X는 고른 묶음의 좌우 바꾸기, Shift+X는 사람 전체 좌우 바꾸기예요. 묶음(몸·발·얼굴·왼손·오른손)을 다 봤으면 G나 '다 봤어요'를 눌러요. 안 본 묶음과 짐작한 점은 정답으로 내보내지 않아요."],
      ['앞뒤 탭 (4)', '사람의 앞뒤, 고른 사람의 부위 앞뒤를 끌거나 ↑↓로 맞춰요. 위가 앞이에요. 정답 기록일 뿐 캐릭터 움직이기는 바뀌지 않아요.'],
      ['검수 탭 (5)', "확인할 것을 체크하고 확정(Ctrl+Enter = 확정 후 다음 샘플)해요. 확정한 샘플만 학습에 들어가요. 확정한 뒤 고치면 검수중으로 돌아가요. 쓰지 않을 그림은 제외(Shift+Delete, 까닭을 적어요)해요. AI가 틀린 곳은 저절로 표시되고, 캐릭터 움직이기 자체가 틀린 곳(관절 옮기기·찢어짐·앞뒤·입)은 골라 둘 수 있어요. 이것은 학습이 아니라 프로그램을 고칠 목록이에요."],
      ['그 밖의 키', 'Ctrl+Z 되돌리기, Ctrl+Shift+Z 다시 하기, H 덮개 숨기기, PageUp / PageDown 이전·다음 샘플, Space를 누른 채 끌기 = 화면 옮기기, 휠 = 확대. 한글 자판이어도 그대로 들어요. 고친 것은 1초 뒤 저절로 저장돼요.'],
      ['학습 데이터 모음', "캐릭터 작업실의 '학습 데이터 모음…'(또는 AI 칸)을 누르면 모은 샘플이 작은 그림으로 보여요. 위쪽에 상태별 개수, 학습용·검증용·시험용 개수, 관절 묶음마다 '다 봤어요' 한 사람 수, 저장 공간이 나와요. 상태·나누기·문제(비슷한 그림, 내보내기 문제, AI 오류 종류)로 걸러 봐요. 그림을 누르면 정답 고치기 창이 열리고, 닫으면 모음으로 돌아와요."],
      ['한꺼번에 하기', "그림 위 네모를 체크해 여러 개를 고른 뒤 제외하기(까닭을 꼭 적어요), 검수중으로 되돌리기, 지우기를 해요. 확정은 한꺼번에 하지 않아요. 안 본 정답이 학습에 들어가면 AI가 틀리게 배우니까, 확정은 샘플마다 열어서 보고 해요."],
      ['비슷한 그림', "거의 같은 그림(예: 같은 그림을 조금 고친 것)은 저절로 한 묶음이 돼요. 한 묶음은 늘 같은 나누기(학습·검증·시험)로 가서, 시험용 그림이 학습용으로 새지 않아요. 거의 같은 그림은 내보낼 때 가장 최근에 확정한 하나만 들어가요. 서로 다른 그림이면 '비슷한 그림' 단추를 눌러 '다른 그림이에요'를 골라요."],
      ['나누기 (학습·검증·시험)', '확정하는 순간 학습용(약 70%)·검증용(약 15%)·시험용(약 15%) 중 하나로 정해지고 바뀌지 않아요. 자료가 늘어도 시험용이 흔들리지 않아서, 나중에 기본 모델과 내 모델을 같은 시험용으로 견줄 수 있어요.'],
      ['내보내기', "모음의 '내보내기…'(또는 AI 칸의 '학습 데이터 내보내기')를 눌러요. 먼저 '내보내기 전 살펴보기'에 문제가 나와요(빈 마스크, 그림 밖 점, 안 본 묶음, 확정 안 한 샘플 등). 이름을 누르면 그 샘플이 열려요. 'ZIP으로 받기'나 '폴더에 넣기…'를 누르면 확정한 샘플만 '포테리깅학습' 폴더 안의 data-날짜 폴더로 나가요. 그림은 NAI 정보 없이 다시 구운 PNG(또는 JPG)예요."],
      ['무엇이 들어가나요', "coco 폴더에 사람 윤곽, 부위 20가지, 관절 17점, 관절 133점(뼈대 찾기 AI와 같은 차례), 가려진 모양(확실하다고 한 것만)이 들어가요. yolo-seg에는 사람·부위 윤곽, yolo-det에는 사람·머리·손·눈 상자가 들어가요. 짐작한 점과 '다 봤어요'를 안 한 묶음의 점은 정답 없음(0, 0, 0)으로 나가요. 캐릭터 움직이기 자체가 틀린 곳은 학습 자료가 아니라 engine-issues.json에 따로 적어요."],
      ['다음에 또 내보낼 때', "새 ZIP 속 data-로 시작하는 폴더만 처음 '포테리깅학습' 폴더 안에 넣으면 돼요. '폴더에 넣기…'로 그 폴더를 고르면 바로 더해져요. 이 자료는 이 컴퓨터에서만 써요. 그림이 들어 있으니 공개된 곳에 올리지 마세요."],
      ['눈 상자 다 봤어요', "관절 탭의 눈 상자 칸에서 눈 상자를 다 보고 고쳤으면 '다 봤어요', 눈이 안 보이는 그림이면 '안 보여요'를 눌러요. 둘 다 안 누른 사람이 있는 그림은 눈 찾기 학습 자료에서 빠져요. 빠진 눈을 '없음'으로 잘못 가르치지 않으려는 거예요."],
      ['가르치기: 내 컴퓨터', "내보낸 ZIP을 풀면 '포테리깅학습' 폴더에 학습하기.bat이 있어요. 두 번 누르고 번호를 골라요: 1 사람 찾기, 2 눈 찾기, 3 둘 다(추천), 4 머리·손 찾기, 5 관절 점 찾기. 처음 한 번은 학습 도구(약 3GB)를 받느라 10~30분 걸려요. GTX 1650(4GB)이면 사람·눈 찾기가 그림 100장에 30분~1시간쯤이고, 관절 점 모델은 머리 부분만 가르쳐요(실험). 창을 닫아도 다시 누르면 이어서 해요."],
      ['가르치기: 코랩', "그래픽카드가 약하면 '코랩에서-학습하기.ipynb'를 구글 코랩에서 열어요. 첫 칸에서 그림을 올려도 되는지 한 번 더 물어요(그림이 내 구글 계정으로 올라가요). 관절 점 모델은 코랩(T4)에서 모델 전체를 가르쳐요. 인물 윤곽·인물별 나누기는 아직 직접 하는 고급 과정이에요."],
      ['가르친 모델 넣기', "다 가르치면 '결과' 폴더에 내-리깅-모델.potatomodel이 생겨요. 설정 > AI 팩 > 내 리깅 모델 > '모델팩 넣기…'로 한 번에 넣어요(자리마다 '넣기…'로 .onnx를 하나씩 넣어도 돼요). 넣을 때 한 번 돌려 보고 모양이 안 맞으면 넣지 않고 까닭을 알려 줘요. 넣으면 바로 켜지고, 캐릭터 움직이기가 그 모델을 써요."],
      ['되돌리기', "자리마다 3판까지 기억해요. '기본 / 내 모델'로 언제든 바꾸고, '이전 판으로'로 앞 판을 써요. 모델팩이 마음에 안 들면 '팩 넣기 전으로'를 눌러요. 지워도 학습 도구의 결과 폴더 파일은 그대로예요."],
      ['견주기', "AI 칸의 '내 리깅 모델 견주기…'(또는 내 리깅 모델 칸의 '견주기…')를 눌러요. 확정한 시험용(test) 샘플로 기본 모델과 내 모델을 차례로 돌려 표로 보여 줘요: 찾기는 상자 AP·재현율, 관절 점은 OKS·묶음별 PCK·좌우 바뀜, 윤곽은 IoU예요. 높을수록 좋고 좌우 바뀜·오차는 낮을수록 좋아요. 시험용이 20장보다 적으면 들쭉날쭉해요. 더 못한 샘플은 눌러서 바로 열어 봐요."],
      ['라이선스', "가르친 모델은 혼자 쓰는 용도예요. 학습 도구 Ultralytics는 AGPL-3.0이고, 눈·손 찾기의 바탕 모델은 OpenRAIL 사용 제한이, 관절 점 모델은 원래 학습 자료 약관이 따라가요. 남에게 나눠 주지 마세요. 그림은 내 컴퓨터에만 있어요."],
      ['컴퓨터 사양', '정답 고치기는 GTX 1650 4GB 정도면 넉넉해요. AI는 샘플을 처음 만들 때와 눌러서 고르기를 할 때만 돌아요. 그림 한 장에 PNG 약 3~6MB를 써요.']]],
    ['NAI 정보·제미나이', [
      ['그림 정보 (NAI)', '보관함 그림을 우클릭하거나 AI 칸의 그림 정보 보기를 누르면, 그 그림을 만든 프롬프트, 빼고 싶은 것, 인물별 설명, 씨앗, 설정을 보고 복사해요. 정보를 지운 그림도 투명도에 숨은 정보가 남아 있으면 읽어요.'],
      ['프롬프트로 찾기', `AI 칸의 프롬프트로 보관함 그림 찾기에서 smile, ep3처럼 적으면 그 태그가 든 그림을 찾아요. 쉼표로 나누면 모두 들어간 그림만 나와요. 누르면 보관함에서 골라져요. 보관함 위 찾기 칸(${K('bin.find')})에서도 프롬프트로 찾아요.`],
      ['API 금액과 예산', "제미나이 키를 넣으면 아래 상태 줄에 이번 달 API 금액이 보여요. 누르면 한 달 예산을 정해요. 넘으면 빨개지고 한 번 알려 드려요. 대사 번역(그림 속 글자 포함), AI로 번역·다듬기, 대사 초안, AI 더빙, AI 영상은 창에 '예상 금액 약 …원'이 보이고, 끝나면 알림에 방금 쓴 금액을 알려요. 말로 그림 고치기도 보내기 전에 한 장 값을 보여요. 기록이 500번을 넘어 옛 줄이 빠져도 그 달 합계는 그대로예요. 같은 일을 같은 모델로 두 번 넘게 하면 지난 기록(최근 8번)으로 어림을 맞춰서 '(지난 N번 기록으로 보정)'이라고 적혀요."],
      ['AI 더빙', '줄마다 대사·목소리·말투를 정해요. \'캐릭터 목소리\'에 이름·목소리·기본 말투를 저장해 골라 써요. 말풍선(지금 페이지·모든 페이지)이나 영상 글자·자막에서 대사를 가져와요. 줄마다 듣기·다시·저장, 이어서 듣기, 따로 저장·이어 붙여 저장을 해요. \'영상에 넣기\'는 한 덩어리로·대사마다 따로·글자 나오는 때에 맞춰 소리 줄에 넣어요. 만든 소리는 다시 열어도 남아 있어요.'],
      ['AI 더빙 바로 열기', '영상 작업실에서는 글자·자막을 고르고 \'이 글자를 AI 더빙…\'을 눌러요. 컷 작업실에서는 메뉴 AI > 고른 말풍선·글자를 AI 더빙으로를 써요.'],
      ['AI 영상 만들기', "메뉴 AI > 제미나이 > AI 영상 만들기를 눌러요. ① 만드는 방식을 골라요: 그림 한 장을 움직이기(지금 그림판이 첫 장면), 첫 장면→끝 장면 잇기(끝 그림은 다른 그림판·보관함·파일에서), 참고 그림으로 새로 만들기(인물 A·인물 B는 3장까지, 분위기·소품까지 모두 6장), 글로만 만들기. ② 재료를 넣어요. 참고 그림은 이름이나 짧은 설명을 적으면 앱이 '1번 그림은 인물 A' 같은 영어 문장을 알아서 붙여요. 실제로 보내는 글은 '보낼 글 보기'에서 봐요. ③ 어떻게 움직일지 적고(영어가 더 잘 통해요), 대사 줄에 인물·대사·말투를 넣고, 소리(효과음·배경 음악·소리 없음)를 골라요. 대사는 입 모양에 맞춰 말해요. ④ 길이(3~15초, 첫→끝 잇기는 10초까지)·비율·화질을 고르면 그 길이와 화질의 예상 금액이 바로 보여요. ⑤ 영상 만들기를 누르면 오른쪽에 쌓여요. 창을 닫아도 계속 만들어요."],
      ['AI 영상: 초안 → 다듬기 → 완성', "돈을 아끼려면 먼저 초안(360p·720p, 1초에 약 30~95원)으로 움직임을 봐요. 마음에 들면 오른쪽에서 '말로 고치기'(바꿀 곳만 말하면 나머지는 그대로), '뒤로 이어 만들기'(한 번에 3~10초, 모두 30초까지)로 다듬고, 마지막에 '고화질로 완성하기'로 1080p·4K를 만들어요(1080p·4K는 구글이 늘려 만든 화질이에요). 다듬은 판은 v2, v3…로 원래 영상 아래에 남아요. 구글 서버에 영상 기록이 지워져 이어서 다듬을 수 없으면 '같은 설정으로 새로 만들기'를 눌러요. 이때는 움직임이 처음과 달라져요."],
      ['더빙·AI 영상 멈추기', '더빙과 AI 영상을 만드는 동안에도 되돌리기를 쓸 수 있어요. 상태 줄의 멈추기를 누르면 바로 멈춰요.'],
      ['바쁘거나 끊길 때', '구글 쪽이 붐비거나 인터넷이 잠깐 끊기면 몇 초 뒤 스스로 세 번까지 다시 보내요. 하루 한도를 다 쓴 것처럼 기다려도 안 되는 때는 바로 알려 줘요. 번역·초안·그림 고치기처럼 오래 걸리는 일은 알림의 멈추기를 누르면 멈춰요. 이미 보낸 요청은 금액이 나올 수 있어요.'],
      ["모델 고르기", "글 모델은 설정 > AI와 API에서 골라요. 말로 그림 고치기, AI 더빙, AI 영상(고급), 영상 자막 번역(읽기·번역 모델)은 그 창 안의 모델 목록에서 골라요(이 넷은 설정 > 실험실에서 켜면 보여요). 맨 위가 추천 모델이고, 이름 옆과 칸 아래에 '보통 크기 그림 한 장 약 …원'처럼 대략의 값이 보여요. 목록에 없는 모델은 맨 아래 '직접 입력…'을 골라 이름을 적어요. 구글이 끝낸 모델은 목록에 없고, 쓰던 모델이 끝났으면 앱을 켤 때 한 번 추천 모델로 바꾸고 알려 드려요."],
      ["제미나이 키 보관", "설치판(윈도우·맥)에서는 제미나이 키를 이 컴퓨터의 보안 저장소(윈도우 자격 증명 관리자, 맥 키체인)에 넣어 두고, 앱 설정·백업·오류 기록에는 남기지 않아요. 예전에 넣은 키는 앱을 켤 때 스스로 옮겨요. 리눅스판처럼 보안 저장소가 없으면 예전처럼 이 컴퓨터의 앱 설정에 둬요. HTML판은 키 칸 아래에서 '이 브라우저에 저장'과 '이 창에만 기억'(창을 닫거나 새로 고치면 잊어요) 가운데 골라요. HTML판에서는 이 컴퓨터에서 파일로 연 다른 HTML 파일도 브라우저에 저장된 키와 보관함 그림을 읽을 수 있어서, 여러 사람이 쓰는 컴퓨터라면 '이 창에만 기억'을 고르거나 설치판을 써 주세요. 키 칸 아래에 어디에 두었는지 알려 드려요."],
      ["말로 그림 고치기", "설정 > 실험실에서 '말로 그림 고치기'를 켜면 이미지 작업실의 AI 칸과 명령 찾기에 보여요. 바꾸고 싶은 것을 글로 적으면 제미나이가 그림을 고쳐 줘요. 기본 모델은 나노 바나나 3이고, 보통 크기 그림 한 장 값이 예전 기본 모델의 절반쯤이에요. 창의 그림 모델 목록에서 다른 모델을 고를 수 있고, 보내기 전에 한 장 값이 보여요."],
      ["영상 자막 번역", "실험실에서 켜는 '영상 자막 번역'은 영상 화면에 박힌 자막 글자를 읽어 번역해요. 말소리는 듣지 않아요(말을 받아 적으려면 영상 작업실의 자동 자막을 써요). 번역 모델은 Gemini 3.8 Flash가 기본이고, 더 잘 번역하려면 Gemini 4 Carbon을 골라요. 번역한 자막은 영상 위에 보여 주고 SRT·ASS 자막 파일이나 자막을 입힌 MP4로 저장해요."]]],
  ].filter(([t]) => !HELP_IF[t] || HELP_IF[t]());
}
// 긴 설명(200자 넘게)은 문장 사이에서 200자쯤씩 나눠 보여요 (검수 104): 첫 덩이는 요점, 나머지는 '알아 둘 것' 아래에 덩이마다 줄을 바꿔서.
// 괄호 안 문장에서는 나누지 않고, 번호 차례(①②)가 있는 글은 차례마다 줄을 바꿔요 (차례 하나가 길면 그 안도 나눠요)
const HELP_CHUNK = 200;
function helpChunks(t) {
  t = t.trim(); if (t.length <= HELP_CHUNK) return t ? [t] : [];
  const cut = []; let depth = 0;   // 괄호·따옴표 안인지 (단축키 이름의 '['·']'는 세지 않아요: 'Ctrl+Shift+['처럼 짝이 없어서)
  for (let i = 0; i < t.length - 1; i++) {
    const c = t[i];
    if ('(‘“'.includes(c)) depth++;
    else if (')’”'.includes(c) && depth > 0) depth--;
    else if (!depth && '.!?'.includes(c) && t[i + 1] === ' ' && /[요다죠까]$/.test(t.slice(0, i).replace(/[)'"’”]+$/, ''))) cut.push(i + 1);
  }
  const out = []; let from = 0, prev = 0;
  for (const c of [...cut, t.length]) { if (c - from > HELP_CHUNK && prev > from) { out.push(t.slice(from, prev).trim()); from = prev; } prev = c; }
  const rest = t.slice(from).trim(); if (rest) { if (out.length && rest.length < 50) out[out.length - 1] += ' ' + rest; else out.push(rest); }
  return out;
}
function helpCell(t) {
  t = String(t);
  if (t.length > HELP_CHUNK && t.includes('①') && t.includes('②')) {
    const [head, ...steps] = t.split(/(?=[①-⑳])/), hs = helpChunks(head);
    return [hs[0] || null, ...hs.slice(1).map(x => h('span.help-step', null, x)), ...steps.flatMap(x => helpChunks(x).map(c => h('span.help-step', null, c)))];
  }
  if (t.length <= HELP_CHUNK) return t;
  const [head, ...rest] = helpChunks(t); if (!rest.length) return t;
  return [head, ...rest.map((x, i) => h('span.help-more', null, i ? null : h('b', null, '알아 둘 것 '), x))];
}
function helpDialog() {
  const S = helpSections(), none = h('p.empty', { hidden: true, style: 'padding:12px 0' }, '찾는 말이 든 줄이 없어요. 다른 말로 찾아보세요.');
  let d = null;
  // '이번 판에 새로 생긴 것'의 줄: 열기 = 그 기능을 바로 (다른 작업실 것이면 그 작업실로 가서), 자세히 = 아래 자세한 설명 줄로
  const open = id => {
    const c = cmd(id); if (!c) return; if (d) d.close();
    const r = roomOfCmd(c); if (r && r !== settings.get('room')) settings.set('room', r);
    // 못 여는 까닭은 그 명령이 아는 까닭(c.why, 예: R2 그림이 없어요)을 먼저, 없으면 지금 상태로 본 까닭(whyNot, ui/whynot.js)을 보여요. 둘 다 없을 때만 늘 쓰는 글로
    setTimeout(() => { if (canRun(c)) return run(id); const t = c.title.replace(/….*$/, ''), w = String(whyNot(c) || '').trim();
      toast(`'${t}'${jo(t, '은/는')} 지금 열 수 없어요. ` + (w ? w.replace(/([^.!?])$/, '$1.') : '그림판·페이지·장면이 있을 때 써요. 사용법(F1)의 자세한 설명을 봐 주세요.')); }, 60);
  };
  const more = key => {
    const [sec, row] = key.split('|'); if (find.value) { find.value = ''; filter(); }
    const tr = body.querySelector(`.help-sec[data-sec="${CSS.escape(sec)}"] tr[data-row="${CSS.escape(row)}"]`); if (!tr) return;
    body.scrollTop += tr.getBoundingClientRect().top - body.getBoundingClientRect().top - 8;
    tr.classList.add('help-hit'); setTimeout(() => tr.classList.remove('help-hit'), 1600);
  };
  const go = (t, a) => { const n = t === NEW_SEC && NEWS.find(x => x[0] === a); if (!n) return null; const [, , id, key] = n;
    return h('span.help-go', null, id && cmd(id) && h('button.link', { onclick: () => open(id) }, '열기'), key && h('button.link', { onclick: () => more(key) }, '자세히')); };
  const secs = S.map(([t, rows]) => h('section.help-sec', { 'data-sec': t }, h('h3', null, t), h('table.plan', null, h('tbody', null, rows.map(([a, b]) => h('tr', { 'data-row': a }, h('th', { scope: 'row' }, a), h('td', null, helpCell(b), go(t, a))))))));
  const body = h('div.help', null, ...secs, none);
  // 찾기: 제목이나 설명에 그 말이 든 줄만 남겨요 (칸 이름이 맞으면 그 칸을 통째로)
  const filter = () => {
    const q = find.value.toLowerCase().replace(/\s+/g, '');   // 띄어쓰기는 보지 않아요 ('Ctrl+E'로도 'Ctrl + E'를, '그림넣기'로도 '그림 넣기'를 찾게)
    secs.forEach(s => { const all = !q || s.dataset.sec.toLowerCase().replace(/\s+/g, '').includes(q); let n = 0; s.querySelectorAll('tr').forEach(tr => { const on = all || tr.textContent.toLowerCase().replace(/\s+/g, '').includes(q); tr.hidden = !on; n += on; }); s.hidden = !n; });
    none.hidden = secs.some(s => !s.hidden); body.scrollTop = 0;
  };
  const find = h('input.text', { type: 'search', placeholder: '사용법에서 찾기 (예: 되돌리기, 흰칠, PageUp)', 'aria-label': '사용법에서 찾기', style: 'width:100%', oninput: filter });
  const toc = h('div.help-toc', { style: 'display:flex;flex-wrap:wrap;gap:4px' }, S.map(([t]) => h('button.btn.small', { onclick: () => { if (find.value) { find.value = ''; filter(); } const s = secs.find(x => x.dataset.sec === t); body.scrollTop = s.offsetTop - body.offsetTop; } }, t)));
  d = dialog({ title: '사용법', wide: true, buttons: [{ label: '단축키 보기', run: () => { settingsDialog('keys'); } }, { label: '닫기', primary: true }], body: h('div.vid-form', null, find, toc, body) });
  setTimeout(() => find.focus(), 30);
}
// 오류 기록: 생긴 오류와 거절을 모아 보고, 파일로 저장하거나 복사해요
function errDialog() {
  const L = errLog();
  const d = dialog({ title: '오류 기록', wide: true, buttons: [{ label: '기록 지우기', run: () => { errClear(); } }, { label: '복사', run: () => { navigator.clipboard.writeText(errText()).then(() => toast('오류 기록을 복사했어요.'), () => toast('복사하지 못했어요. 파일로 저장해 주세요.')); return false; } }, { label: '파일로 저장', primary: true, run: () => { download(new Blob([errText()], { type: 'text/plain' }), `${APP_NAME} 오류 기록 ${new Date().toISOString().slice(0, 10)}.txt`); return false; } }],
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
const mbText = n => fitMb(n);   // 크기 글은 앱 어디서나 하나로 (1MB = 1,000,000바이트, core/fitsize.js, 검수 98)
const whatIn = p => [p.media && `그림 ${p.media}장`, p.pages && `페이지 ${p.pages}쪽`, p.scenes && `장면 ${p.scenes}개`, p.canvases && `그림판 ${p.canvases}개`].filter(Boolean).join(' · ') || '빈 작업';
const uniqName = (base, names) => { const S = new Set(names); if (!S.has(base)) return base; let n = 2; while (S.has(`${base} ${n}`)) n++; return `${base} ${n}`; };
const plain = n => /^새 작업( \d+)?$/.test(n || '');
const eul = n => jo(n, '을/를');   // 이름 뒤 을/를 (숫자·영어로 끝나도 읽는 소리로)
// 작업마다 마지막에 쓰던 작업실: 작업을 바꾸면 그 작업실로 열어요 (컷 작업은 컷 작업실로)
const ROOMS_KEY = NS + '.rooms', roomMap = () => { try { return JSON.parse(localStorage.getItem(ROOMS_KEY) || '{}'); } catch (_) { return {}; } };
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
    const canvas = async () => { if (!cv || !cv.layers.length) return false; const t = await flatten(cv, null, Math.min(1, 480 / Math.max(cv.w, cv.h))); fitTo(t.width, t.height); g.drawImage(t, 0, 0); return true; };   // 작게 합쳐요 (큰 그림판을 제 크기로 합치면 작업을 바꿀 때 멈춰요)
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
  if (held()) return askLeave().then(ok => (ok ? switchTo(id) : false));   // 끝난 결과가 엉뚱한 작업에 들어가지 않게: 기다릴지, 멈추고 바꿀지 물어요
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
// Ctrl+Tab(HTML판은 Ctrl+`): 바로 전 작업으로. Ctrl을 누른 채 Tab을 더 누르면 처음 누를 때의 최근 차례를 따라 더 앞의 작업으로 (Shift는 거꾸로).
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
  else if (cyc) cyc.at = was;   // 못 바꿨으면(저장 못 함, 하는 일이 도는 중) 다음에 누를 때 같은 작업부터 다시 해요
}
addEventListener('keyup', e => { if (e.key === 'Control' || e.key === 'Meta' || e.key === 'Alt') { clearTimeout(cycT); endCycle(); } });   // 단축키를 Alt+…로 바꿨어도 손을 떼면 끝나요

async function projectsDialog() {
  await thumbNow();
  const list = h('div.proj-list'), find = h('input.text', { type: 'search', placeholder: '작업 이름으로 찾기', 'aria-label': '작업 찾기', oninput: () => draw() }), use = h('p.set-note.proj-use'), urls = [];
  const d = dialog({ title: '작업 목록', wide: true, onClose: () => urls.forEach(u => URL.revokeObjectURL(u)), body: h('div.vid-form', null, find, list, use,
    h('div.btn-row', null, h('button.btn.small', { onclick: () => backup([state.project.id]), title: '지금 작업과 그 안의 그림을 ZIP 파일 하나로 저장해요. 다른 컴퓨터로 옮기거나 따로 남겨 둘 때 써요.' }, '이 작업 백업'), h('button.btn.small', { onclick: () => backup(null), title: '모든 작업을 ZIP 파일 하나로 저장해요. 그림이 많으면 파일이 커요.' }, '모든 작업 백업'),
      h('button.btn.small', { onclick: () => pickJobs('.zip,application/zip', { stay: true, after: draw }), title: '백업 ZIP을 작업 목록에 들여와요. 같은 작업이 이미 있으면 사본으로 넣을지, 덮어쓸지 물어요.' }, '백업 들여오기…'))),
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
    if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(u => { if (u && u.usage != null) use.textContent = `작업 ${all.length}개 · 이 컴퓨터의 저장 공간 ${mbText(u.usage)} 쓰는 중${u.quota ? `, 남은 공간 약 ${mbText(Math.max(0, u.quota - u.usage))}` : ''}. 안 쓰는 그림은 파일 → '보관함 관리 ▸'의 '안 쓰는 그림 정리'로 비워요.`; }).catch(() => {});
  };
  draw();
}
// 백업: ids가 없으면 모든 작업
async function backup(ids, name) {
  const b = busy('백업 파일을 만드는 중이에요.');
  try {
    const { backupZip } = await import('./core/backup.js'), step = (a, n, k) => b.set(k === 'zip' ? `파일을 묶는 중이에요. ${a} / ${n}` : `백업 파일을 만드는 중이에요. 작업 ${a} / ${n}`);
    let r;
    try { r = await backupZip(ids, step, false, { settings: !ids }); }   // 모든 작업 백업에는 설정·코드 표·내 흰칠 모델도 (검수 15)
    catch (e) {
      // 필수 파일이 없으면 멈추고 알려요. 그래도 나머지를 건지고 싶으면 사용자가 골라서 빼고 묶어요 (하나가 없다고 작업 전체를 못 옮기면 안 되니까요)
      if (!e.missing) throw e;
      const names = e.missing.slice(0, 5).map(x => `'${x.name}'`).join(', ') + (e.missing.length > 5 ? ` 외 ${e.missing.length - 5}개` : '');
      if (!await confirmBox('없는 파일이 있어요', `백업에 꼭 들어가야 할 파일 ${e.missing.length}개(${names})를 이 컴퓨터에서 찾지 못했어요. 이대로 묶으면 그 그림·소리는 백업에 빠져요. 없는 파일은 빼고 나머지만 백업할까요?`, '빼고 백업', true)) { b.done('백업하지 못했어요. ' + e.message, 'err'); return; }
      r = await backupZip(ids, step, true, { settings: !ids });
    }
    b.set('저장하는 중이에요.');
    const ok = await download(r.blob, `${APP_NAME} 백업 ${new Date().toISOString().slice(0, 10)}${ids ? ' ' + (name || state.project.name || '') : ''}.zip`);
    const lost = r.missing && r.missing.length ? ` 없는 파일 ${r.missing.length}개는 빠졌어요.` : '';
    const with_ = r.set ? ['설정', r.set.tables && '이미지 코드 표', r.set.mine && '내 흰칠 모델'].filter(Boolean).join('·') : '', what = `작업 ${r.count}개${with_ ? '와 ' + with_ : ''}`;   // 실제로 넣은 것만, 조사는 끝 말에 맞춰요
    b.done(ok && r.recovery ? '현재 편집 내용을 복구용 ZIP에 담았어요. 이 컴퓨터의 작업 저장은 실패했어요. 창을 닫기 전에 저장 공간을 확보하고 다시 저장해 주세요.' + lost : ok ? `${what}${eul(what)} 백업 파일(${mbText(r.blob.size)})로 저장했어요. 백업 들여오기로 언제든 되살려요.${r.set ? ' 제미나이 키와 R2 열쇠는 넣지 않았어요.' : ''}` + lost : '', ok && lost ? 'err' : '');
  } catch (e) { b.done('백업하지 못했어요. ' + (e.message || ''), 'err'); }
}
// 파일 고르기 → 작업 파일 열기 (백업 ZIP)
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
  for (const f of olds) toast(`'${f.name}'${jo(f.name, '은/는')} 열 수 없는 파일이에요. ${APP_NAME}의 백업 ZIP이나 그림 파일을 놓아 주세요.`, 'err');
}
const askHow = (dup, fresh) => new Promise(res => dialog({ title: '백업 들여오기', onClose: v => res(v || null),
  body: h('div', null,
    h('p.dlg-text', null, `이 백업의 작업 가운데 ${dup.length}개가 이미 있어요: ${dup.slice(0, 4).map(x => `'${x.p.name}'`).join(', ')}${dup.length > 4 ? ` 외 ${dup.length - 4}개` : ''}.` + (fresh ? ` 나머지 ${fresh}개는 새로 들어와요.` : '')),
    h('p.dlg-text', null, '사본으로 들여오면 이미 있는 작업은 그대로 두고 백업을 새 작업으로 하나 더 넣어요. 덮어쓰면 이미 있는 작업이 백업 때 모습으로 돌아가요(덮어쓴 것은 되돌릴 수 없어요). 건너뛰면 이미 있는 작업은 그대로 둬요.')),
  buttons: [{ label: '취소' }, { label: '건너뛰기', value: 'skip' }, { label: '덮어쓰기', danger: true, value: 'over' }, { label: '사본으로', primary: true, value: 'copy' }] }));
// 백업 들여오기. 같은 작업이 이미 있으면 사본으로·덮어쓰기·건너뛰기를 물어요. 작업 하나만 들여왔으면 바로 열어요 (stay = 작업 목록 창에서는 열지 않고 목록만 새로)
async function restoreFlow(file, { stay = false, info: given = null } = {}) {
  const { readBackup, restoreBackup } = await import('./core/backup.js');
  let info = given; if (!info) try { info = await readBackup(file); } catch (e) {
    const items = await expandItems([{ file, dir: '' }]).catch(() => []);   // 백업이 아니라 그림이 든 ZIP이면 보관함으로
    if (items.length) { toast(`'${file.name}'${jo(file.name, '은/는')} 백업이 아니라 그림 묶음이라 보관함에 넣었어요.`); await importInto(items); return; }
    toast(e.message || '들여오지 못했어요.', 'err'); return;
  }
  if (!info.projects.length) { if (info.settings) await restoreSet(info, true); else toast('이 백업에는 작업이 들어 있지 않아요.', 'err'); if (info.close) info.close(); return; }
  if (held() && !await askLeave('백업을 들여올 수 있어요')) return;
  const dup = info.projects.filter(x => x.exists); let how = 'skip';
  if (dup.length) { how = await askHow(dup, info.projects.length - dup.length); if (!how) return; }
  const b = busy('백업을 들여오는 중이에요.');
  try {
    if (!await saveSure()) throw new Error('현재 작업을 먼저 저장하거나 백업해 주세요.');
    const r = await restoreBackup(info, how, (a, n) => b.set(`백업을 들여오는 중이에요. 작업 ${a} / ${n}`));
    b.done([r.added && `작업 ${r.added}개를 들여왔어요.`, r.copied && `${r.copied}개는 사본으로 넣었어요.`, r.replaced && `${r.replaced}개는 백업 때 모습으로 덮어썼어요.`, r.skipped && `이미 있는 ${r.skipped}개는 그대로 뒀어요.`].filter(Boolean).join(' ') || '들여올 작업이 없었어요.');
    if (r.ids.includes(state.project.id)) await openProject(state.project.id, true);   // 덮어쓴 것이 지금 작업이면 다시 읽어요
    else if (!stay && r.ids.length === 1) await switchTo(r.ids[0]);
    loadRecent();
    if (info.settings) await restoreSet(info);
  } catch (e) { b.done('백업을 들여오다가 멈췄어요. ' + (e.message || ''), 'err'); }
  finally { if (info.close) info.close(); }
}
// 백업에 든 설정·이미지 코드 표·내 흰칠 모델 되살리기: 지금 설정이 바뀌니 먼저 물어요 (검수 15)
async function restoreSet(info, alone) {
  const w = info.settings.what || {}, has = [w.settings && '설정', w.tables && `이미지 코드 표 ${w.tables}개`, w.mine && `내 흰칠 모델 ${w.mine}개`].filter(Boolean).join(', ');
  if (!(await import('./core/setpack.js')).packChanges(info.settings)) {   // 이 PC와 다 같으면 묻지 않아요. 설정만 든 ZIP이면 아무 일 없이 끝난 것처럼 보이지 않게 알려요
    if (alone) toast(`이 백업에 든 ${has || '설정'}${jo(has || '설정', '은/는')} 이 컴퓨터와 같아서 바꿀 것이 없어요.`);
    return;
  }
  if (!await confirmBox('설정도 되살릴까요?', `이 백업에는 ${has || '설정'}도 들어 있어요. 이 컴퓨터에 되살리면 지금 설정이 백업 때 설정으로 바뀌어요. 이 컴퓨터에 있는 코드 표는 백업 것이 더 새것일 때만 바꿔요. 제미나이 키와 R2 열쇠는 백업에 없어서 다시 적어 주세요.`, '되살리기')) return;
  try {
    const [{ applyPack }, cz] = await Promise.all([import('./core/setpack.js'), import('./ui/czlearn.js')]), r = await applyPack(info.settings, cz.putMineFiles);
    toast(`설정을 되살렸어요.${r.tables ? ` 이미지 코드 표 ${r.tables}개를 넣었어요.` : ''}${r.mine ? ` 내 흰칠 모델 ${r.mine}개를 넣었어요.` : ''}${r.fail ? ` ${r.fail}개는 적지 못했어요. 설정 칸이 꽉 찼을 수 있어요.` : ''}`, r.fail ? 'err' : '');
  } catch (e) { toast('설정을 되살리지 못했어요. ' + ((e && e.message) || ''), 'err'); }
}
// 새 작업 창: 이름, 시작할 작업실, (컷이면) 페이지 크기. 그림·폴더·ZIP을 이 창에 끌어 놓으면 바로 시작해요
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
      h('p.set-note', null, isBlank() ? '지금 작업이 비어 있어서, 새로 만들지 않고 그 자리를 써요. ' : `지금 작업은 그대로 남고, 작업 목록이나 ${fmtKeys(keysOf('file.nextProject')) || '작업 이름 옆 단추'}로 돌아가요. `, h('button.link', { onclick: () => { d.close(); pickJobs('.zip,.json,application/zip,application/json'); } }, '저장해 둔 백업 파일 열기…'))),
    buttons: [{ label: '취소' }, { label: '만들기', primary: true, run: () => { start(); return false; } }] });
  // 이름: 지금 빈 작업에 이름을 붙여 뒀으면 그 이름, 아니면 겹치지 않는 '새 작업 N'
  if (isBlank() && !plain(state.project.name)) { nm.value = state.project.name; nm.select(); }
  else listProjects().then(ps => { if (nm.value === '새 작업') { nm.value = uniqName('새 작업', ps.filter(p => !(p.id === state.project.id && isBlank())).map(p => p.name)); nm.select(); } }).catch(() => {});
  const back = d.el.parentElement || d.el;   // 창 바깥의 어두운 곳에 놓아도 받아요
  back.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
  back.addEventListener('dragleave', e => { if (!back.contains(e.relatedTarget)) drop.classList.remove('over'); });
  back.addEventListener('drop', e => { if (![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); e.stopPropagation(); drop.classList.remove('over'); fromDrop(e.dataTransfer).then(items => { if (items.length) start(items); else if (items.jobs) d.close(); else toast('넣을 그림이 없어요. 그림 파일이나 폴더, 그림이 든 ZIP을 놓아 주세요.', 'err'); }); });
  async function start(items) {
    if (going) return; if (held() && !await askLeave('새 작업을 만들 수 있어요')) return;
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
    else if (made.length && room === 'video') placeFromBin(made.map(m => m.id), undefined, 0);
  }
}


const KIND = { write: '글쓰기', translate: '번역', dub: '더빙', video: 'AI 영상', edit: '그림 고치기' };
// 예전 판의 NovelAI 기록(kind 'nai …')은 빼고 보여요
const gemLog = () => usageLog().filter(r => !String(r.kind).startsWith('nai'));
// API 기록을 표 계산 프로그램(엑셀 등)에서 여는 CSV로: 시각·작업·종류·모델·토큰·어림 금액
function usageCsv(L) {
  const q = v => { const t = String(v ?? ''); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const rows = [['시각', '작업', '종류', '모델', '입력 토큰', '출력 토큰', '생각 토큰', '어림 금액(달러)', '어림 금액(원)'],
    ...L.map(r => { const usd = costOf(r) || 0; return [new Date(r.t).toLocaleString('sv-SE').replace('T', ' '), r.proj || '', KIND[r.kind] || r.kind, r.model || '', r.in || 0, r.out || 0, r.th || 0, usd.toFixed(6), Math.round(usd * krw())]; })];
  const csv = '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n');   // 맨 앞 BOM: 엑셀에서 한글이 깨지지 않게
  download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${APP_NAME} API 기록 ${new Date().toISOString().slice(0, 10)}.csv`);
}
function usageDialog() {
  const L = gemLog(), T = totals(usageAll()), more = usageAll().some(r => r.sum);   // 합계는 목록에서 밀려난 것까지 세요
  const rate = h('input.num', { type: 'number', min: 500, max: 3000, step: 10, value: krw(), 'aria-label': '1달러가 몇 원인지', style: 'width:80px', onchange: e => { settings.set('krw', Math.min(3000, Math.max(500, +e.target.value || 1340))); d.close(); usageDialog(); } });
  const byProj = new Map(); for (const r of L) byProj.set(r.proj || '(이름 모름)', (byProj.get(r.proj || '(이름 모름)') || 0) + (costOf(r) || 0));
  const d = dialog({ title: 'API 사용 기록', wide: true, buttons: [{ label: '기록 지우기', run: () => { confirmBox('API 사용 기록 지우기', '사용 기록을 모두 지울까요? 이번 달 금액도 0원부터 다시 세요. 실제 청구 금액은 바뀌지 않아요.', '지우기', true).then(v => { if (v) { usageClear(); emit(); } else usageDialog(); }); } }, ...(L.length ? [{ label: 'CSV로 저장', run: () => { usageCsv(L); return false; } }] : []), { label: '닫기', primary: true }],
    body: L.length ? h('div.vid-form', null,
      h('table.plan', null, h('tbody', null, [['오늘', T.day], ['이번 달', T.month], ['전체', T.all]].map(([t, v]) => h('tr', null, h('th', { scope: 'row' }, t), h('td', null, money(v)))))),
      h('h3.dlg-sub', null, more ? '작업별 합계 (최근 500번)' : '작업별 합계'),
      h('table.plan.use-proj', null, h('tbody', null, [...byProj].sort((a, b) => b[1] - a[1]).map(([n, v]) => h('tr', null, h('th', { scope: 'row' }, n), h('td', null, money(v)))))),
      h('p.dlg-text', null, '금액은 제미나이 요금표로 어림한 값이에요. 실제 청구액은 구글이 정해요.'),
      h('label.field', null, h('span.field-name', null, '1달러 ='), rate, h('span.field-unit', null, '원')),
      h('table.plan', null, h('tbody', null, L.slice(0, 200).map(r => h('tr', null, h('td.plan-when', null, new Date(r.t).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })), h('th', { scope: 'row' }, KIND[r.kind] || r.kind), h('td', null, modelName(r.model)), h('td.plan-when', null, `보냄 ${(r.in || 0).toLocaleString('ko-KR')} / 받음 ${((r.out || 0) + (r.th || 0)).toLocaleString('ko-KR')} 토큰`), h('td.plan-when', null, money(costOf(r))))))))
      : h('p.dlg-text', null, '아직 기록이 없어요. 제미나이를 쓰면 여기에 남고, 금액도 어림해 보여 줘요.') });
}
// 새 판 확인: 깃허브에 올라온 포테 스튜디오 판(태그 pote-v…) 중 가장 새것과 견줘요. 알파(v2.0.0-alpha.…)는 보지 않아요
const verNum = v => { const m = /(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.(\d+))?/.exec(v) || []; return [+m[1] || 0, +m[2] || 0, +m[3] || 0, m[4] ? ({ alpha: 0, beta: 1, rc: 2 }[m[4]] ?? 0) : 9, +m[5] || 0]; };
const newer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < 5; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
// 설치판: 새 판을 스스로 받아 설치하고 다시 켜요. 안 되면 아래의 '받는 곳 열기' 안내로 넘어가요
async function selfUpdate() {
  const T = window.__TAURI__; if (!T || !T.updater) return false;
  let up = null; try { up = await T.updater.check(); } catch (_) { return false; }
  if (!up) return false;
  const msg = h('p.dlg-text', { role: 'status' }, '\u00a0'), bar = h('div.job-bar', null, h('span', { style: 'width:0%' }));
  const d = dialog({ title: '새 판이 나왔어요', body: h('div.vid-form', null, h('p.dlg-text', null, `지금 쓰는 판은 ${VERSION}, 새 판은 ${up.version}${jo(up.version, '이에요/예요')}. 받아서 설치한 뒤 ${APP_NAME}가 잠깐 닫혔다가 새 판으로 다시 열려요. 작업은 그대로 남아요.`), bar, msg),
    buttons: [{ label: '나중에' }, { label: '지금 업데이트', primary: true, run: () => { go(); return false; } }] });
  let busyNow = false;
  const go = async () => {
    if (busyNow) return; busyNow = true;
    try {
      if (!await saveSure()) throw new Error('현재 작업을 저장하지 못했어요.');
      await beforeClose();   // 설치하는 동안 앱이 닫혀요: 설정·기록도 다 적어 두고 (검수 122)
      let total = 0, got = 0;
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
    const top = (await res.json()).filter(r => /^pote-v2\./.test(r.tag_name) && !r.draft).sort((a, b) => newer(a.tag_name, b.tag_name) ? -1 : 1)[0];
    settings.set('updSeen', Date.now());
    if (top && newer(top.tag_name.replace(/^pote-v/, ''), VERSION)) { dialog({ title: '새 판이 나왔어요', body: h('div', null, h('p.dlg-text', null, `지금 쓰는 판은 ${VERSION}, 새 판은 ${top.tag_name.replace(/^pote-v/, '')}${jo(top.tag_name.replace(/^pote-v/, ''), '이에요/예요')}. 받는 곳에서 설치 파일이나 HTML 파일을 받아 주세요. 작업은 그대로 남아요.`)), buttons: [{ label: '나중에' }, { label: '받는 곳 열기', primary: true, run: () => { window.open(top.html_url, '_blank', 'noopener'); } }] }); return true; }
    if (!quiet) toast('지금 쓰는 판이 가장 새 판이에요.');
  } catch (_) { if (!quiet) toast('새 판이 있는지 확인하지 못했어요. 인터넷 연결을 확인해 주세요.', 'err'); }
  return false;
}

function adultDialog(then) {
  dialog({ dismiss: false,
    body: h('p.dlg-text.adult-q', null, '당신은 만19세 이상 성인입니까?'),
    buttons: [
      { label: '아니요', run: () => { settings.set('askedAdult', true); } },
      { label: '예', primary: true, run: () => { settings.set('askedAdult', true); settings.set('adultAt', new Date().toISOString()); settings.set('adult', true); } },
    ], onClose: () => then && then() });
}

// 단축키를 바꾸려고 새 키를 기다리는 중이면, 그 기다림을 그만두는 함수예요 (한 번에 하나만)
let keyWait = null;
const stopKeyWait = () => { if (keyWait) { const f = keyWait; keyWait = null; f(); } };
// 단축키 창: '모든 작업실'(공통) 명령 다음에 작업실마다 묶어 보여요. 이름 없이 숨은 다른 키(Ctrl+Y = 다시 하기)는 원래 명령 줄에 함께 보여요.
// 같은 키라도 서로 다른 작업실 전용이면 따로 써요. 같은 자리(같은 작업실, 또는 둘 다 공통)끼리 겹치면 그쪽 키를 비우고, 공통과 작업실 것이 겹치면 알려만 줘요 (그 작업실에서는 작업실 것이 먼저)
const roomTitle = r => r ? ((ROOMS.find(x => x.id === r) || {}).title || r) + ' 작업실' : '모든 작업실';
const whereNames = L => L.map(o => `'${nameOf(o)}'(${roomTitle(roomOfCmd(o))})`).join(', ');
const sameAct = (a, b) => aliasOf(a) === b.id || aliasOf(b) === a.id || (!!aliasOf(a) && aliasOf(a) === aliasOf(b));   // 같은 일의 다른 키끼리
function setKey(c, k) {
  if (k && browserTakes(k)) { toast(`${fmtKeys(k)} 키는 브라우저가 먼저 가져가서(탭·창 닫기, 탭 넘기기 등) HTML판에서는 들지 않아요. 다른 키를 골라 주세요. 설치판에서는 쓸 수 있어요.`, 'err'); return false; }
  const r = roomOfCmd(c), all = clashOf(c.id, k), clear = all.filter(o => roomOfCmd(o) === r), share = all.filter(o => roomOfCmd(o) !== r), K = fmtKeys(k);
  settings.set('keys', { ...settings.get('keys'), ...Object.fromEntries(clear.map(o => [o.id, ''])), [c.id]: k });
  const said = clear.filter(o => !sameAct(o, c));
  if (said.length) toast(`${K} 키는 ${whereNames(said)}에서 쓰던 키라서 그쪽 단축키는 비웠어요.`);
  else if (share.length && !r) toast(`${K} 키는 ${whereNames(share)}에서도 써요. 그 작업실에서는 그쪽이 먼저고, 다른 작업실에서는 '${nameOf(c)}' 쪽으로 가요.`);
  else if (share.length) toast(`${roomTitle(r)}에서는 ${K} 키가 '${nameOf(c)}' 쪽으로 가고, 다른 작업실에서는 그대로 ${whereNames(share)} 쪽이에요.`);
  return true;
}
// 처음 키로: 내가 바꾼 것을 지워요. 그사이 같은 자리의 다른 명령이 그 키를 쓰고 있으면 그쪽을 비워요
function resetKey(c) {
  const ks = { ...settings.get('keys') }, def = c.keys || '', clear = clashOf(c.id, def).filter(o => roomOfCmd(o) === roomOfCmd(c) && !sameAct(o, c));
  delete ks[c.id]; clear.forEach(o => { ks[o.id] = ''; }); settings.set('keys', ks);
  if (clear.length) toast(`처음 키(${fmtKeys(def)})는 ${whereNames(clear)}에서 쓰고 있어서 그쪽 단축키는 비웠어요.`);
}
const KEY_ORDER = ['파일', '편집', '보기', '작업실', '레이어', '고르기', '도구', '컷', '영상', 'AI', '도움말'];   // 단축키 창에서 묶는 차례
let keyFind = '';   // 단축키 창의 찾기 칸 (창을 다시 그려도 남아요)
function keysPane() {
  const box = h('div.keys'), MI = c => { const i = KEY_ORDER.indexOf(c.menu); return i < 0 ? 99 : i; };
  const again = () => { const y = box.scrollTop; draw(); box.scrollTop = y; };   // 키를 바꾼 뒤 다시 그려도 보던 자리 그대로 (긴 목록 맨 위로 튀지 않게)
  const wait = (b, c) => {
    stopKeyWait(); b.textContent = '새 키를 누르세요'; b.classList.add('wait');
    const away = e => { if (e.target !== b) stopKeyWait(); };   // 다른 곳(찾기 칸, 다른 칸)을 누르면 기다리기를 그만둬요. 거기서 적는 글자가 단축키로 잡히지 않게
    const f = e => {
      e.preventDefault(); e.stopPropagation(); const k0 = baseKey(e); if (!k0) return;   // Ctrl·Shift·Alt만 누른 동안은 더 기다려요
      if (k0 === 'Escape') { stopKeyWait(); return; }
      if (k0 === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) settings.set('keys', { ...settings.get('keys'), [c.id]: '' });
      else if (!setKey(c, keyName(e))) { stopKeyWait(); return; }
      stopKeyWait(); again();
    };
    addEventListener('keydown', f, true); addEventListener('pointerdown', away, true);
    keyWait = () => { removeEventListener('keydown', f, true); removeEventListener('pointerdown', away, true); b.classList.remove('wait'); b.textContent = fmtKeys(keysOf(c.id)) || '없음'; };
  };
  const btn = (c, alt) => { const k = keysOf(c.id), bad = browserTakes(k), b = h('button.key-btn' + (bad ? '.bad' : '') + (alt ? '.alt' : ''), { 'data-cmd': c.id, title: (alt ? '같은 일을 하는 다른 키예요. ' : '') + (bad ? '브라우저가 먼저 가져가는 키라서 HTML판에서는 들지 않아요(설치판에서는 들어요). 눌러서 다른 키로 바꿔요.' : '눌러서 새 키를 정해요'), onclick: () => wait(b, c) }, fmtKeys(k) || '없음'); return b; };
  const draw = () => {
    const q = keyFind.toLowerCase().replace(/\s+/g, ''), alias = cmds().filter(a => !a.title && aliasOf(a)), groups = new Map([[null, []], ...ROOMS.map(r => [r.id, []])]), mine = settings.get('keys');
    for (const c of cmds()) {
      if (!c.title || c.nopal) continue;   // 편집 메뉴의 '지금 작업실 것' 줄은 그 작업실 명령의 키를 따라요
      // 비운 다른 키도 내가 바꾼 것이면 '없음'으로 남겨 다시 정할 수 있게. HTML판에서 브라우저가 가져가는 처음 키(그림판 넘기기의 Ctrl+Tab 등, 설치판 몫)는 보이지 않아요
      const others = alias.filter(a => aliasOf(a) === c.id && (a.id in mine || (keysOf(a.id) && !browserTakes(keysOf(a.id)))));
      if (q && ![c.title, c.menu || '', c.words || '', ...[c, ...others].map(o => fmtKeys(keysOf(o.id)))].join(' ').toLowerCase().replace(/\s+/g, '').includes(q)) continue;   // 띄어쓰기 없이 견줘요 (Ctrl+E로도 찾게)
      const r = roomOfCmd(c); if (!groups.has(r)) groups.set(r, []); groups.get(r).push([c, others]);
    }
    const rows = [];
    for (const [r, L] of groups) {
      if (!L.length) continue;
      rows.push(h('div.key-group', null, roomTitle(r), h('small', null, r ? '이 작업실에서만 들어요. 같은 키의 공통 명령보다 먼저예요' : '어느 작업실에서나 들어요')));
      L.map((x, i) => [x, i]).sort((a, b) => MI(a[0][0]) - MI(b[0][0]) || a[1] - b[1]).forEach(([[c, others]]) => {
        const own = [c, ...others].some(o => o.id in mine);
        rows.push(h('div.key-row', { 'data-row': c.id }, h('span.key-menu', null, c.menu || ''), h('span.key-title', null, c.title),
          h('span.key-btns', null, btn(c), ...others.map(o => btn(o, true)),
            own && h('button.icon-btn.key-reset', { title: `처음 키로 (${[c, ...others].map(o => fmtKeys(o.keys || '') || '없음').join(', ')})`, 'aria-label': `${c.title} 처음 키로`, onclick: () => { stopKeyWait(); [c, ...others].forEach(resetKey); again(); } }, icon('undo', 14)))));
      });
    }
    box.replaceChildren(...(rows.length ? rows : [h('p.empty', { style: 'padding:10px' }, '그런 명령이 없어요. 다른 말로 찾아보세요.')]));
  };
  draw();
  const find = h('input.text', { type: 'search', value: keyFind, placeholder: '명령 이름이나 키로 찾기 (예: 흰칠, Ctrl + E)', 'aria-label': '단축키 찾기', style: 'width:320px', oninput: e => { keyFind = e.target.value; stopKeyWait(); draw(); } });
  return [
    h('p.set-note', null, '바꿀 키를 누른 다음 새 키를 누르세요. Esc는 그만두기, Backspace는 단축키 없애기예요. 같은 키라도 작업실이 다르면 따로 써요.' + (isApp() ? '' : ' HTML판에서는 Ctrl+W·Ctrl+Tab처럼 브라우저가 먼저 가져가는 키는 쓸 수 없어요.')),
    find, box,
    h('button.btn', { onclick: () => { stopKeyWait(); settings.set('keys', {}); again(); } }, '모든 단축키 처음으로'),
  ];
}
function settingsDialog(tab = 'screen') {
  const TABS = [['screen', '화면'], ['api', 'AI와 API'], ['mcp', 'AI 연결(MCP)'], ['packs', 'AI 팩'], ['backup', '백업'], ['lab', '실험실'], ['keys', '단축키'], ['about', '정보']];
  const nav = h('div.set-nav', { role: 'tablist' }), pane = h('div.set-pane');
  const d = dialog({ title: '설정', wide: true, body: h('div.set', null, nav, pane), buttons: [{ label: '닫기', primary: true }] , onClose: stopKeyWait });
  const radio = (name, cur, opts, on) => h('div.choice', { role: 'radiogroup' }, opts.map(([v, title, desc]) => h('label.choice-item' + (v === cur ? '.on' : ''), null,
    h('input', { type: 'radio', name, checked: v === cur, onchange: () => { on(v); show(tab); } }), h('span', null, h('b', null, title), h('small', null, desc)))));
  const P = {
    screen: () => [
      h('h3', null, '그림을 끌어다 놓으면'),
      radio('drop', settings.get('dropNew') ? 'new' : 'layer', [['layer', '지금 그림판에 레이어로', '열려 있는 그림 위에 겹쳐 올려요. Shift를 누르고 놓으면 새 그림판으로 열려요.'], ['new', '새 그림판(탭)으로', '그림마다 탭을 새로 열어요. Shift를 누르고 놓으면 지금 그림판에 레이어로 올라가요.']], v => settings.set('dropNew', v === 'new')),
      h('h3', null, '컷 작업실에서 보관함 그림을 한 번 누르면'),
      radio('binClick', settings.get('binClick') === 'place' ? 'place' : 'pick', [['pick', '고르기', '한 번 누르면 골라지고, 두 번 누르거나 Enter를 누르면 컷으로 놓여요. Ctrl·Shift로 여러 장을 고르면 고른 차례대로 번호가 붙어요.'], ['place', '바로 놓기', '한 번 누르면 바로 컷으로 놓여요(고른 컷이 있으면 그 컷에). 여러 장은 Ctrl·Shift로 골라요.']], v => settings.set('binClick', v)),
      h('h3', null, '밝기'),
      radio('theme', settings.get('theme'), [['dark', '어두운 화면', '그림의 색이 가장 정확하게 보여요.'], ['light', '밝은 화면', '밝은 곳에서 일하거나 흰 종이 위 그림을 볼 때 편해요.'], ['system', '컴퓨터 설정 따르기', '윈도우의 밝게·어둡게 설정을 따라가요.']], v => { settings.set('theme', v); applyTheme(); }),
      h('h3', null, '글씨 크기'),
      radio('fontScale', String(settings.get('fontScale') || 1), FONT_SCALES, v => { settings.set('fontScale', +v); applyFont(); }),
      h('label.check', null, h('input', { type: 'checkbox', checked: !!settings.get('toolNames'), onchange: e => { settings.set('toolNames', e.target.checked); applyFont(); } }), '왼쪽 도구 단추에 이름도 보여 주기 (도구 칸이 조금 넓어져요)'),
      h('h3', null, '도움말'),
      h('label.check', null, h('input', { type: 'checkbox', checked: settings.get('hints'), onchange: e => settings.set('hints', e.target.checked) }), '아래 상태 줄에 지금 도구의 쓰는 법 보여 주기'),
      h('h3', null, '움직임'),
      h('label.check', null, h('input', { type: 'checkbox', checked: settings.get('motion') !== false, onchange: e => settings.set('motion', e.target.checked) }), '토스트·탭·메뉴에 가벼운 움직임 쓰기'),
      h('p.set-note', null, '컴퓨터에서 \'움직임 줄이기\'를 켜 두었으면 이 칸과 상관없이 움직임을 쓰지 않아요.'),
    ],
    api: () => {
      const out = h('p.set-note', { role: 'status' });
      return [
        h('h3', null, '성인 확인'),
        settings.get('adult')
          ? h('p.set-note', null, `확인을 마쳤어요 (${new Date(settings.get('adultAt')).toLocaleDateString('ko-KR')}). `, h('button.link', { onclick: () => { settings.set('adult', false); show('api'); } }, '확인 취소'))
          : h('div', null, h('p.set-note', null, 'AI 기능을 쓰려면 성인 확인이 필요해요.'), h('button.btn.primary', { onclick: () => adultDialog(() => show('api')) }, '성인 확인하기')),
        h('h3', null, '구글 제미나이 API 키'),
        h('input.text.wide', { type: 'password', value: geminiKey(), placeholder: 'AIza…', autocomplete: 'off', 'aria-label': 'API 키', onchange: e => setGeminiKey(e.target.value).then(() => { const n = pane.querySelector('.key-place'); if (n) n.textContent = keyNote(); }) }),   // 안내 글만 고쳐요: 칸을 통째로 다시 그리면 키를 넣고 바로 누른 '이 창에만 기억'이 사라져요 (검수 17)
        h('p.set-note.key-place', null, keyNote()),   // 키를 어디에 두었는지 (설치판: 보안 저장소)
        keyPlace().why === 'web' ? radio('keyKeep', keepMode(), [['save', '이 브라우저에 저장', '다음에 열어도 키가 남아 있어요.'], ['tab', '이 창에만 기억', '어디에도 저장하지 않아요. 창을 닫거나 새로 고치면 잊어서 다시 넣어야 해요.']], setKeep) : null,   // HTML판만: 키를 어디에 둘지
        modelPick({ use: 'text', slot: 'textModel', label: '글 모델', value: settings.get('textModel'), onChange: v => settings.set('textModel', v) }),
        h('div.btn-row', null, h('button.btn', { onclick: async e => { e.target.disabled = true; out.textContent = '확인하는 중이에요.'; try { await check(); out.textContent = '연결됐어요. 안전 설정을 끈 요청을 서버가 받았어요.'; } catch (err) { out.textContent = err.message; } e.target.disabled = false; } }, '연결 확인')), out,
        h('h3', null, '사용 기록'),
        (() => { const L = gemLog(), m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0); const M = L.filter(r => r.t >= +m0), tin = M.reduce((a, r) => a + (r.in || 0), 0), tout = M.reduce((a, r) => a + (r.out || 0), 0);
          return h('p.set-note', null, `이번 달 요청 ${M.length}번, 보낸 글 ${tin.toLocaleString('ko-KR')}토큰, 받은 글 ${tout.toLocaleString('ko-KR')}토큰 (토큰은 AI가 글의 양을 세는 단위예요). `, h('button.link', { onclick: usageDialog }, '기록 보기')); })(),
        h('h3', null, '안전 설정'),
        h('p.set-note', null, `모든 요청에서 구글의 안전 설정 ${SAFETY_CATEGORIES.length}가지를 "끔"으로 보내요. 다른 안내문은 덧붙이지 않아요.`),
        h('p.set-note', null, '안전 설정을 꺼도 구글에는 끌 수 없는 거름막이 따로 있어요. 그래서 일부 요청은 여전히 거절될 수 있고, 그때는 어디서 왜 막혔는지 알려 드려요.'),
      ];
    },
    mcp: () => [h('h3', null, 'AI 연결(MCP)'), mcpPanel()],
    keys: () => keysPane(),
    backup: () => backupPane(() => tab === 'backup' && pane.isConnected && show('backup')),
    lab: () => [
      h('p.set-note', null, '아직 다듬는 중인 기능이에요. 켜면 그 기능이 메뉴·AI 칸·명령 찾기에 나타나고, 끄면 화면 어디에도 보이지 않아요. 작업에 넣어 둔 결과는 끄더라도 그대로 남아요.'),
      ...LAB.map(l => h('label.lab-item', null,
        h('span.switch', null, h('input', { type: 'checkbox', role: 'switch', checked: labOn(l.id), onchange: e => { settings.set('lab', { ...(settings.get('lab') || {}), [l.id]: e.target.checked }); } }), h('span.switch-knob', { 'aria-hidden': 'true' })),
        h('span', null, h('b', null, l.title), h('small', null, l.about)))),
    ],
    about: () => [
      h('h3', null, APP_NAME + ' ' + VERSION),
      h('p.set-note', null, '그림 편집, 만화 컷, 영상을 한곳에서 만드는 프로그램이에요. 작업은 이 컴퓨터에 저장돼요.'),
      h('div.btn-row', null, h('button.btn', { onclick: () => checkUpdate(false) }, '새 판 확인')),
      h('label.check', null, h('input', { type: 'checkbox', checked: settings.get('autoUpd') !== false, onchange: e => settings.set('autoUpd', e.target.checked) }), '켤 때 하루에 한 번 새 판이 있는지 확인하기'),
    ],
  };
  const show = t => {
    stopKeyWait(); tab = t;   // 다른 칸으로 가면 새 키 기다리기를 그만둬요 (거기서 적는 글자가 단축키로 잡히지 않게)
    nav.replaceChildren(...TABS.map(([id, title]) => h('button.set-tab' + (id === t ? '.on' : ''), { role: 'tab', 'aria-selected': String(id === t), onclick: () => show(id) }, title)));
    if (t === 'packs') { pane.replaceChildren(h('p.set-note', null, '팩을 확인하는 중이에요.')); packsPane(() => tab === 'packs' && show('packs')).then(kids => { if (tab === 'packs') pane.replaceChildren(...kids); }); return; }
    pane.replaceChildren(...P[t]());
  };
  show(tab);
}

// ---------- 시작 ----------
async function start() {
  applyTheme(); matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
  loadKey(); for (const [k, a, b] of moveModels()) setTimeout(() => toast(`${k}로 고른 ${modelName(a)} 모델은 구글이 끝내서, 추천하는 ${modelName(b)} 모델로 바꿨어요. 설정 > AI와 API에서 바꿀 수 있어요.`), 600);   // 키를 미리 읽고, 끝난 모델은 한 번만 옮겨요
  setUseTag(() => state.project && state.project.name);   // API 기록에 작업 이름을 붙여요
  applyFont(); applyMotion(); calm.addEventListener('change', applyMotion); settings.on(k => { if (k === 'motion') applyMotion(); if (k === 'theme') applyTheme(); if (k === 'fontScale' || k === 'toolNames') applyFont(); });
  swatchList();
  setErrHandler(e => { console.error(e); noteDetail(e.code || 'error', e.message || '', (e.detail ? e.detail + ' / ' : '') + String(e.stack || '').split('\n').slice(0, 4).join(' | ')); toast(e.message || '문제가 생겼어요.', 'err'); });
  setErrUi(errDialog, () => (ROOMS.find(r => r.id === settings.get('room')) || {}).title || '');
  // 어디서도 잡지 못한 오류도 화면을 막지 않고 기록에만 남겨요
  addEventListener('error', e => logErr('알 수 없는 오류', e.message, `${e.filename || ''}:${e.lineno || ''} ${e.error && e.error.stack ? String(e.error.stack).split('\n').slice(0, 4).join(' | ') : ''}`));
  addEventListener('unhandledrejection', e => { const r = e.reason || {}; logErr('알 수 없는 오류', r.message || String(r), (r.code ? r.code + ' / ' : '') + (r.detail ? r.detail + ' / ' : '') + String(r.stack || '').split('\n').slice(0, 4).join(' | ')); });
  registerCmds(); build();
  setHeavyHandler(n => toast(`저장하지 못한 그림이 메모리에 ${mbText(n)}쯤 쌓였어요. 더 그리면 앱이 느려질 수 있어요. 지금 '이 작업 백업'으로 파일을 남기고 저장 공간을 비워 주세요.`, 'err'));
  setSaveErrHandler(why => toast('작업을 저장하지 못하고 있어요. 저장 공간이 모자라거나 막혀 있을 수 있어요. 파일 메뉴의 \'이 작업 백업\'으로 작업을 파일로 따로 남겨 두세요. (' + why + ')', 'err'));
  setHeldHandler(() => { const w = heldWhat().filter(Boolean)[0], j = w && jobs.find(x => x.state === 'run' && x.title === w && x.canStop); toast(w ? `'${w}' 일이 끝난 뒤에 되돌릴 수 있어요.${j ? ' 아래 상태 줄의 멈추기로 멈출 수도 있어요.' : ''}` : '지금 하는 작업이 끝난 뒤에 되돌릴 수 있어요.'); });
  setTellHandler(t => toast(t));   // 컷·영상 작업실의 되돌리기가 알릴 것 (다른 작업실에서 한 일이라 여기서는 안 되돌리는 것 등)
  let warned = false; setOtherTabHandler(k => { if (k === 'reloaded') toast('다른 탭에서 고친 내용을 불러왔어요.'); else if (!warned) { warned = true; toast('이 작업이 다른 탭에도 열려 있어요. 한쪽에서 고치면 다른 쪽이 그 내용을 따라가요. 두 탭에서 동시에 고치지는 마세요.'); } });
  loadMyFonts();   // 받아 둔 글꼴(글꼴 모음)을 글꼴 목록에 올려요. 파일은 쓸 때 읽어요
  settings.onFail(() => idb.get('blobs', 'settings:failTold').catch(() => 0).then(t => { if (Date.now() - (+t || 0) < 20 * 36e5) return; idb.put('blobs', 'settings:failTold', Date.now()).catch(() => {}); toast('설정 칸이 꽉 차서 설정을 그곳에 적지 못했어요. 대신 다른 저장 공간에 한 벌 적어 두어서 다시 켜도 그대로예요.' + (keyPlace().where === 'plain' && geminiKey() && settings.unsaved('apiKey') ? ' 다만 제미나이 키는 그곳에 적지 않아서, 다시 켜면 키를 다시 넣어야 해요.' : '') + ' 설정 칸을 비우면 제자리에 다시 적어요.', 'err', { label: '설정 칸 보기', run: () => import('./ui/lsview.js').then(f => f.openStoreView()) }); }));   // 하루에 한 번만 (켤 때마다 되풀이하지 않게, 검수 55)
  guardClose(() => toast('설정과 작업을 저장하고 닫는 중이에요. 잠깐만 기다려 주세요.'));   // 설치판: 창을 닫기 전에 설정·기록·작업을 다 적어요. 그동안 아무 표시가 없으면 한 번 더 눌러 저장 중에 닫히니 알려요 (검수 122)
  const bootErr = await boot(); tidyMedia().catch(() => {}); setTimeout(() => gcBlobs().catch(() => {}), 8000);   // 켤 때 저장 공간 정리: 보관함에서 뺀 그림처럼 어디에도 안 쓰는 조각을 지워요
  loadRecent(); addEventListener('visibilitychange', () => { if (document.hidden) thumbNow(); });   // 창을 내릴 때 작업 목록 미리보기를 새로
  if (bootErr) setTimeout(() => toast('마지막 작업을 열지 못해서 새 작업으로 시작했어요. 파일 메뉴의 작업 목록에서 다시 열어 볼 수 있어요. (' + bootErr + ')', 'err'), 300);   // 작업을 열 때 안 쓰는 그림을 치워요
  renderChrome(); mountRoom(); refresh();
  onChange(refresh); onTick(renderStatus);
  loadKey().then(() => { if (geminiKey()) refresh(); });   // 보안 저장소에서 키를 읽고 나면 키가 있어야 보이는 칸(더빙·API 금액)을 다시 그려요
  const guard = () => { if (!isBlank()) { askPersist(); off(); } }, off = onChange(() => guard()); guard(); startAutoBackup();   // 작업이 생기면 저장 공간 보호를 한 번 부탁하고, 때가 되면 자동 백업을 해요
  settings.on(k => {
    if (k === 'room' || k === 'lab' || k === 'keys' || k === 'statusBar') renderChrome();
    if (k === 'statusBar') dispatchEvent(new Event('resize'));
    if (k === 'room') keepRoom();
    if (k === 'room') mountRoom();
    if (k === 'dock' || k === 'lab') renderDock(els.work, els.center);
    refresh();
  });
  addEventListener('keydown', e => { if (document.querySelector('#vsStudio:not([hidden])')) return;   // 영상 자막 번역 창이 떠 있으면 밑의 편집기는 키를 받지 않아요
    if (document.querySelector('.dlg-back') && (keyName(e) !== keysOf('view.palette') || document.querySelector('.pal-dlg'))) return; if (handleKey(e)) closeMenu(); });   // 창이 떠 있어도 명령 찾기 키(내가 바꾼 키)는 들어요
  // 패널에서 초점이 빠지면 패널을 다시 그려요. 단추를 누르고 있는 중이면 뗀 뒤에 그려요 (누른 단추·끌던 칸이 사라져 누른 것이 없어지지 않게)
  let down = false; for (const [t, v] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false]]) document.addEventListener(t, () => { down = v; }, true);
  // 이름표: data-tip이 있는 단추(도구 줄 등)는 마우스를 올리면 바로 이름과 단축키가 떠요
  let tip = null; const tipOff = () => { if (tip) { tip.remove(); tip = null; } };
  document.addEventListener('pointerover', e => { const b = e.target.closest && e.target.closest('[data-tip]'); if (!b) return tipOff(); if (tip && tip.owner === b) return; tipOff();
    const r = b.getBoundingClientRect(); tip = h('div.tip', { role: 'tooltip' }, b.dataset.tip, b.dataset.tipkey ? h('kbd', null, b.dataset.tipkey) : null); tip.owner = b;
    tip.style.left = r.right + 8 + 'px'; tip.style.top = r.top + r.height / 2 - 13 + 'px'; document.body.append(tip); });
  for (const t of ['pointerdown', 'scroll', 'blur']) addEventListener(t, tipOff, true);
  // 그림판·시간 막대를 끄는 동안은 화면 꾸밈 움직임을 쉬어요 (붓질과 겹치지 않게)
  document.addEventListener('pointerdown', e => { if (e.target.closest && e.target.closest('.viewport, canvas, .tl, .vid-tl')) document.body.setAttribute('data-busy-hand', ''); }, true);
  for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => document.body.removeAttribute('data-busy-hand'), true);
  document.addEventListener('focusout', e => { if (!isRendering() && e.target.closest && e.target.closest('.zone-body')) { if (down) addEventListener('pointerup', () => setTimeout(() => updatePanels()), { once: true }); else setTimeout(() => updatePanels()); } });
  addEventListener('beforeunload', e => {
    settings.flush();
    if (state.saved) return;
    if (state.saveErr) { e.preventDefault(); e.returnValue = true; }
    saveNow();
  });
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
  // 새 판을 처음 켜면 한 번 알려요: 새로 생긴 것은 사용법 맨 앞에 모아 뒀어요 (검수 65). 처음 쓰는 사람(성인 확인 전)에게는 띄우지 않아요
  if (settings.get('seenVer') !== VERSION) { if (settings.get('askedAdult') && VERSION !== 'dev') setTimeout(() => toast(`새 판(${VERSION})이에요. 새로 생긴 것은 사용법(F1) 맨 앞 '${NEW_SEC}'에 모아 두었어요.`, '', { label: '보기', run: helpDialog }), 1500); settings.set('seenVer', VERSION); }
  window.__potato = { state, settings, run, emit, cmds, toast, api: { generate, buildBody, buildInteraction, speak, animate, check, retry: RETRY } };
  import('./core/files.js').then(f => { window.__potato.files = f; });
  import('./legacy/shim.js').then(f => { window.__potato.legacyAi = f.legacyAi; });
  import('./core/ai.js').then(f => { window.__potato.ai = f; }); import('./core/packs.js').then(f => { window.__potato.packs = f; });
  import('./core/select.js').then(f => { window.__potato.sel = f; }); import('./core/cost.js').then(f => { window.__potato.cost = f; });
  import('./core/naimeta.js').then(f => { window.__potato.nai = f; });   // 그림에 든 NAI 정보 읽기 (시험용)
  import('./core/ai.js').then(f => { window.__potato.ai = f; });
  import('./core/encode.js').then(f => { window.__potato.enc = f; });
  import('./rooms/video.js').then(f => { window.__potato.video = f; });
  import('./rooms/image.js').then(f => { window.__potato.image = f; });
  import('./ui/geminitools.js').then(f => { window.__potato.gem = f; });
  import('./rooms/cut.js').then(f => { window.__potato.cut = f; });
  import('./rooms/batch.js').then(f => { window.__potato.batch = f; });
  Promise.all([import('./core/fitsize.js'), import('./rooms/batchfx.js')]).then(([fit, fx]) => { window.__potato.fit = { ...fit, fx }; });   // 용량 맞추기·일괄 처리 보정·워터마크 (시험용)
  Promise.all([import('./ui/r2.js'), import('./core/r2.js'), import('./core/r2vault.js'), import('./core/r2deploy.js'), import('./core/r2cache.js')]).then(([ui, api, vault, deploy, cache]) => { window.__potato.r2 = { ui, api, vault, deploy, cache }; });   // R2 (시험용)
  Promise.all([import('./core/imgcodes.js'), import('./ui/imgcodes.js')]).then(([core, ui]) => { window.__potato.codes = { core, ui }; });   // 이미지 코드 폴더 정리 (시험용)
  import('./core/r2prep.js').then(f => { window.__potato.r2prep = f; });   // R2에 올릴 그림 준비 (시험용)
  import('./ui/autobackup.js').then(f => { window.__potato.autoBackup = f; }); import('./core/backup.js').then(f => { window.__potato.backup = f; });   // 자동 백업 (시험용)
  import('./ui/coverfit.js').then(f => { window.__potato.cfit = f; });   // 흰칠 넓히기·흐리게 (시험용)
  Promise.all([import('./core/models.js'), import('./core/gkey.js'), import('./ui/modelpick.js'), import('./ui/vautocap.js'), import('./api/gemini.js')]).then(([table, key, pick, autocap, api]) => { window.__potato.models = { table, key, pick, autocap, api }; });   // 모델 표·키 보관·자동 자막 (시험용)
  import('./ui/dupes.js').then(f => { window.__potato.dupes = f; });   // 같은 그림 알림 (시험용)
  import('./core/motion.js').then(f => { window.__potato.motion = f; });   // 내 움직임·꾸밈 파일 (시험용)
  import('./core/motioncalc.js').then(f => { window.__potato.mcalc = f; });   // 움직임 계산 (영상에서 따오기 시험용)
  Promise.all([import('./core/script.js'), import('./core/langs.js')]).then(([sc, lg]) => { window.__potato.cutx = { script: sc, langs: lg }; });   // 대사 나누기·말마다 대사 (시험용)
  window.__potato.liq = { makeField, stroke, warp };
  window.__potato.tidy = tidyMedia; import('./core/store.js').then(f => { window.__potato.store = f; });
  import('./ui/bin.js').then(f => { window.__potato.picked = f.picked; });
  window.__potato.toastErr = m => toast(m, 'err');
  Promise.all([import('./core/tsdata.js'), import('./core/rle.js'), import('./core/kp133.js'), import('./ui/tstudio.js'), import('./legacy/shim.js'), import('./ui/tslist.js'), import('./core/tsexport.js'), import('./core/poly.js'), import('./core/files.js'), import('./core/mymodels.js'), import('./ui/tsbench.js'), import('./ui/rigmodels.js')]).then(([data, rle, kp, studio, shim, list, exp, poly, files, models, bench, rigui]) => { window.__potato.ts = { data, rle, kp, studio, shim, list, exp, poly, files, models, bench, rigui }; });   // Training Studio (시험용)
  window.__potato.keys = { keyName, baseKey, keysOf, browserTakes, clashOf, nameOf, roomOf: roomOfCmd, isApp, fmt: fmtKeys, help: () => helpSections() };   // 시험용: 단축키 이름 읽기
}
start();
