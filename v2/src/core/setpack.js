// 백업에 함께 넣는 설정 묶음 (검수 15): 설정, 이미지 코드 표, 영상 자막 번역 설정, 내 필터(.cube) 그림, 내 흰칠 모델.
// '모든 작업 백업'과 자동 백업(따로 '포테 설정 … [settings].zip')에 들어가요. 되살릴 때는 '백업 들여오기'에서 물어본 뒤 되살려요.
// 비밀은 넣지 않아요: 제미나이 키(apiKey)는 빼고, R2 열쇠는 원래 설정에 없어요(이 PC의 보안 저장소). 이 PC에만 맞는 값
// (AI 팩 폴더, 자동 백업 폴더, 성인 확인, 키를 어디에 둘지 고른 것, 금고의 옛 키를 지울 표시)과 파일을 함께 넣지 않는 목록(받은 글꼴, 내 리깅 모델)도 빼요.
// 키를 어디에 둘지('이 창에만 기억')는 이 PC에서 고른 보안 선택이라, 다른 PC의 백업이 바꾸면 이 창에만 두던 키가 브라우저에 적히거나 저장해 둔 키가 지워져요
import { settings } from './settings.js';
import { idb } from './store.js';
import { NS } from './brand.js';

export const SET_DIR = 'pote-settings/';
const JSON_NAME = SET_DIR + 'settings.json';
const SKIP = new Set(['apiKey', '__at', 'packDir', 'autoBackup', 'updSeen', 'adult', 'adultAt', 'askedAdult', 'czMine', 'czMineAt', 'myFonts', 'localFonts', 'myModels', 'keyKeep', 'geminiKeyDrop']);
export const keepOut = k => SKIP.has(k) || /secret|token|password|apikey/i.test(k);
const LOCAL = k => k === NS + '.codes' || k.startsWith(NS + '.codes.') || k === NS + 'VsCfg';
const MINE = ['det', 'segN', 'segM'];
const readJ = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } };

// ZIP에 넣을 파일들 → { files: [{ name, blob }], mark: 바뀌었는지 볼 지문, what: 들어간 것 }
// parts: 'all' = 모두, 'settings' = 설정·코드 표·내 필터 (작아요), 'mine' = 내 흰칠 모델만 (커요: 자동 백업은 바뀐 때만 따로 남겨요)
export async function settingsFiles(parts = 'all') {
  const withSet = parts !== 'mine', withMine = parts !== 'settings';
  const s = {}; if (withSet) for (const [k, v] of Object.entries(settings.all())) if (!keepOut(k) && v !== undefined) s[k] = v;
  const local = {}; if (withSet) try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && LOCAL(k)) local[k] = localStorage.getItem(k); } } catch (_) { /* 못 읽으면 빼요 */ }
  const files = [], mine = {}, rec = withMine ? settings.get('czMine') || {} : {};
  for (const slot of MINE) {
    if (!rec[slot]) continue;
    let b = null; try { b = await idb.get('blobs', 'czmine:' + slot); } catch (_) { /* 없어요 */ }
    if (b) { mine[slot] = rec[slot]; files.push({ name: `${SET_DIR}czmine-${slot}.onnx`, blob: b }); }
  }
  const luts = [];
  for (const x of withSet ? settings.get('adjLuts') || [] : []) {
    let b = null; try { b = x && x.id ? await idb.get('blobs', x.id) : null; } catch (_) { /* 없어요 */ }
    if (b) { luts.push(x.id); files.push({ name: `${SET_DIR}lut-${x.id}.png`, blob: b }); }
  }
  const body = { kind: 'pote-settings', v: 1, settings: s, local, mine, luts };
  const sig = JSON.stringify({ ...body, settings: Object.fromEntries(Object.entries(s).filter(([k]) => !BUSY.test(k))) }), mark = sig.length + ':' + hash(sig);   // 모델 파일은 기록(이름·크기·넣은 때)으로 견줘요
  files.unshift({ name: JSON_NAME, blob: new Blob([JSON.stringify({ ...body, at: Date.now() })], { type: 'application/json' }) });
  const tables = Object.keys(local).filter(k => /^pote\.codes\.[^.]+$/.test(k)).length;
  return { files, mark, what: { settings: Object.keys(s).length, tables, mine: Object.keys(mine).length, luts: luts.length } };
}
// 자주 바뀌는 화면 자리 값은 지문에서 빼요 (그것만 바뀌었으면 자동 백업을 새로 남기지 않아요)
const BUSY = /^(room|dock|selOpt|vidTlH|colorPanelAt|layerFold|adjFold|adjMoreOpen|adjLooksOpen|recentColors|r2Last|r2View|r2Sort|r2Open|cutLast|mvRecent|mvDeckTab|fontStoreTab|newW|newH|newSize|newRoom|newCanvas|statusBar|apiBudgetWarned)$/;
const hash = t => { let a = 0x811c9dc5; for (let i = 0; i < t.length; i++) a = Math.imul(a ^ t.charCodeAt(i), 16777619); return (a >>> 0).toString(36); };

// 백업 ZIP 목록(zipList)에서 설정 묶음 읽기 → null 또는 { json, files: Map(이름 → 조각) }
export async function readPack(entries) {
  const head = entries.find(e => e.name === JSON_NAME); if (!head) return null;
  let json = null; try { json = JSON.parse(await (await head.blob()).text()); } catch (_) { return null; }
  if (!json || json.kind !== 'pote-settings') return null;
  return { json, files: new Map(entries.filter(e => e.name.startsWith(SET_DIR) && e.name !== JSON_NAME).map(e => [e.name.slice(SET_DIR.length), e])), what: { settings: Object.keys(json.settings || {}).length, tables: Object.keys(json.local || {}).filter(k => /^pote\.codes\.[^.]+$/.test(k)).length, mine: Object.keys(json.mine || {}).length } };
}

// 되살리면 바뀌는 것이 있는지: 같은 PC에서 방금 만든 백업처럼 다 같으면 묻지 않아요 (자주 바뀌는 화면 자리 값은 빼고 봐요)
export function packChanges(pk) {
  const j = (pk && pk.json) || {}, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (Object.entries(j.settings || {}).some(([k, v]) => !keepOut(k) && !BUSY.test(k) && !same(settings.get(k), v))) return true;
  const idx = NS + '.codes', theirs = (() => { try { return JSON.parse((j.local || {})[idx] || '[]') || []; } catch (_) { return []; } })(), ours = readJ(idx) || [];
  const atOf = (list, id) => +((list.find(x => x && x.id === id) || {}).at) || 0;
  for (const [k, v] of Object.entries(j.local || {})) {
    if (k === idx || k.endsWith('.bak')) continue;
    let have = null; try { have = localStorage.getItem(k); } catch (_) { /* 못 읽으면 다르다고 봐요 */ }
    if (have === v) continue;
    if (k === NS + 'VsCfg' || have == null) return true;
    const id = k.slice(idx.length + 1); if (atOf(theirs, id) > atOf(ours, id)) return true;
  }
  if ((j.luts || []).some(id => !(settings.get('adjLuts') || []).some(x => x && x.id === id))) return true;
  const rec = settings.get('czMine') || {};
  return Object.entries(j.mine || {}).some(([slot, m]) => MINE.includes(slot) && m && (!rec[slot] || rec[slot].name !== m.name || rec[slot].size !== m.size));
}

// 되살리기. putMine(list) = 내 흰칠 모델 넣기 (ui/czlearn.js). 결과 { settings: 바뀐 칸 수, tables: 넣거나 바꾼 코드 표 수, mine: 모델 수, fail: 못 적은 수 }
export async function applyPack(pk, putMine) {
  const j = pk.json || {}, r = { settings: 0, tables: 0, mine: 0, fail: 0 };
  // 사용자가 되살리기를 골랐으니 이번 실행에서 바꾼 칸도 백업 값으로 바꿔요. 자주 바뀌는 화면 자리 값(지금 연 작업실 등)만 이번에 바꿨으면 그대로 둬요
  r.settings = settings.adopt(Object.fromEntries(Object.entries(j.settings || {}).filter(([k]) => !keepOut(k))), k => !BUSY.test(k)).length;
  // 코드 표: 이 PC에 없는 표는 넣고, 같은 표가 있으면 백업 것이 더 새것일 때만 바꿔요 (바꾸기 전 것은 되돌리기 한 벌로 남겨요)
  const L = j.local || {}, idx = NS + '.codes';
  const theirs = (() => { try { return JSON.parse(L[idx] || '[]') || []; } catch (_) { return []; } })(), ours = readJ(idx) || [];
  const atOf = (list, id) => +((list.find(x => x && x.id === id) || {}).at) || 0;
  const list = [...ours];
  for (const [k, v] of Object.entries(L)) {
    if (k === idx) continue;
    try {
      if (k === NS + 'VsCfg') { localStorage.setItem(k, v); continue; }
      const id = k.slice(idx.length + 1); if (id.endsWith('.bak')) continue;
      const have = localStorage.getItem(k);
      if (have === v) continue;
      if (have != null && atOf(theirs, id) <= atOf(ours, id)) continue;
      if (have != null) localStorage.setItem(k + '.bak', have);
      localStorage.setItem(k, v); r.tables++;
      const t = theirs.find(x => x && x.id === id) || { id, name: id, at: Date.now() };
      const i = list.findIndex(x => x && x.id === id); if (i >= 0) list[i] = t; else list.push(t);
    } catch (_) { r.fail++; }
  }
  if (r.tables) try { localStorage.setItem(idx, JSON.stringify(list.sort((a, b) => (+b.at || 0) - (+a.at || 0)))); } catch (_) { r.fail++; }
  // 내 필터 그림: 이 PC에 없을 때만
  for (const id of j.luts || []) { const e = pk.files.get(`lut-${id}.png`); try { if (e && !await idb.get('blobs', id)) await idb.put('blobs', id, await e.blob('image/png')); } catch (_) { r.fail++; } }
  // 내 흰칠 모델
  const M = [];
  for (const [slot, rec] of Object.entries(j.mine || {})) { const e = pk.files.get(`czmine-${slot}.onnx`); if (MINE.includes(slot) && e && rec) M.push({ slot, rec, file: new File([await e.blob()], rec.name || slot + '.onnx', { lastModified: Date.now() }) }); }
  if (M.length && putMine) r.mine = await putMine(M);
  return r;
}
