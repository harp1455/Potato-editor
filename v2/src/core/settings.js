// 설정: 이 컴퓨터에만 남는 값 (패널 자리, 실험실, 단축키, API 키, 성인 확인)
import { NS } from './brand.js';
const KEY = NS + '.settings';
const DEFAULTS = {
  room: 'image',
  dock: {},                 // 작업실마다 패널 자리: 고른 탭, 넓이, 접힘
  lab: {},                  // 실험실에서 켠 기능 { omni: true }
  motion: true,             // 화면 움직임 (시스템의 움직임 줄이기가 켜져 있으면 늘 꺼요)
  keys: {},                 // 내가 바꾼 단축키 { 명령 이름: 'Ctrl+K' }
  theme: 'dark',
  iop: { url: 'http://127.0.0.1:8080', prompt: '', neg: 'lowres, bad anatomy, bad hands, worst quality', steps: 25, strength: 1, mode: 'layer' },   // IOPaint(사용자 PC에서 따로 켠 채우기 프로그램)
  parts: { url: 'http://127.0.0.1:8091', mergeFace: true },   // 부위 서버(이 PC에서 따로 켠 See-through 부위 모델)
  packDir: '',             // 설치판 AI 팩 저장 폴더 (비우면 앱 데이터 폴더)
  samModel: 'fast',         // 윤곽 모델: fast(작은 모델) | big(큰 모델, 큰 윤곽 팩)
  adult: false,             // 성인 확인을 마쳤는지
  adultAt: '',
  askedAdult: false,
  apiKey: '',
  textModel: 'gemini-3.8-flash',
  imageModel: 'gemini-nano-banana-3',   // 말로 그림 고치기에 쓰는 모델 (beta.16까지 gemini-3.1-flash-image: 그대로 쓰던 설정은 core/models.js가 한 번 옮겨요)
  hints: true,
  meta: 'strip',            // 그림판을 저장할 때 NAI 정보: strip = 지우기, keep = 남기기 (그림판 내보내기 창에서 골라요)
  binMeta: 'strip',         // 보관함 '폴더째 저장' 창의 NAI 정보 (그 창에서만 써요)
  selOpt: {},               // 고르는 도구 값 (허용 범위, 붓 굵기, 번짐)
};

let data = { ...DEFAULTS };
const OLD_KEY = /^(naiToken|nai|naiFillSeed|naiTool_.*|link[A-Z].*)$/;
try { data = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (_) { /* 저장된 값이 깨졌으면 기본값으로 */ }
// 예전 판의 NovelAI·NAIS3 잇기 설정(토큰 등)은 이제 쓰지 않아서 읽을 때 버려요 (다음에 저장할 때 함께 사라져요)
for (const k of Object.keys(data)) if (OLD_KEY.test(k)) delete data[k];

// 적기: 이 창에서 바꾼 칸만 덮어써요. 같은 편집기를 다른 탭에서도 열어 둔 채 설정을 바꾸면, 예전에는 먼저 열린 탭이 낡은 설정 통째로
// 덮어써서 다른 탭에서 바꾼 것(내 검열 모델 기록 등)이 사라졌어요. 저장 공간이 꽉 차서 못 적으면 오래된 기록을 줄이고 한 번 더 해 봐요
const dirty = new Set(), fails = new Set();
let failNoted = false, failing = false;
// 한 벌 더 (검수 55·122): 적으려던 설정을 저장 공간(IndexedDB)에도 적어 둬요 (core/setkeep.js가 이어 줘요). 설치판을 닫을 때 설정이 디스크에 덜 써지거나
// 설정 칸(localStorage)이 꽉 차서 못 적어도, 다시 켤 때 그 한 벌이 더 새것이면 그것으로 되살려요. __at = 적으려던 때 (두 벌 가운데 새것을 가려요)
let stamp = 0, mirrorFn = null, mirrorT = 0, mirrorOut = null, mirrorP = Promise.resolve();
const readDisk = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) { return {}; } };
// 켤 때 설정 칸에 적혀 있던 때 (-1 = 설정 칸이 아예 없음, 0 = 때를 적지 않은 예전 판). 이번에 바꾼 칸(touched)은 한 벌 더 것으로 되돌리지 않아요
const loadAt = (() => { try { const t = localStorage.getItem(KEY); return t == null ? -1 : +(JSON.parse(t) || {}).__at || 0; } catch (_) { return 0; } })(), touched = new Set();
// 한 벌 더 적는 곳이 이어지기 전(켤 때 되살리기를 마치기 전)에는 적을 것을 쥐고 있어요: 되살릴 한 벌을 이번 실행의 옛 설정으로 덮지 않게
function mirrorNow() { clearTimeout(mirrorT); mirrorT = 0; if (!mirrorFn) return mirrorP; const o = mirrorOut; mirrorOut = null; if (o) mirrorP = mirrorP.then(() => mirrorFn(o)).catch(() => {}); return mirrorP; }
function writeOut() {
  const disk = readDisk();
  const out = { ...data, ...disk }; for (const k of dirty) out[k] = data[k]; for (const k of Object.keys(out)) if (OLD_KEY.test(k)) delete out[k];
  out.__at = stamp = Math.max(Date.now(), stamp + 1, +disk.__at + 1 || 0);
  mirrorOut = out; if (!mirrorT) mirrorT = setTimeout(mirrorNow, 400);   // 자주 바뀌어도 잠깐 모아서 한 번에
  localStorage.setItem(KEY, JSON.stringify(out)); dirty.clear(); failing = false;
}
function trimLogs() {   // 다시 만들 수 있는 기록만 줄여요: 오류 기록(가장 새것 100개), 금액 맞추기 기록
  for (const [k, n] of [[NS + '.errlog', 100], [NS + '.costCal', 30]]) { try { const L = JSON.parse(localStorage.getItem(k) || 'null'); if (Array.isArray(L) && L.length > n) localStorage.setItem(k, JSON.stringify(L.slice(0, n))); } catch (_) { /* 그대로 */ } }
}
function save() {
  try { writeOut(); }
  catch (_) {
    try { trimLogs(); writeOut(); }
    catch (e) { failing = e; if (mirrorT) { clearTimeout(mirrorT); mirrorT = setTimeout(mirrorNow, 60); } if (!failNoted && fails.size) { failNoted = true; fails.forEach(f => { try { f(e); } catch (_) { /* 알리지 못해도 이번 실행 동안은 유지 */ } }); } }   // 저장 공간이 막혀 있어도 이번 실행 동안은 유지. 한 벌 더가 하나뿐인 사본이라 조금만 모으고 곧 적어요
  }
}
const subs = new Set();
// 다른 탭이 바꾼 내 흰칠 모델 기록은 바로 따라가요 (검수 9: 이 탭이 기억한 옛 기록으로 덮어써서 새로 넣은 모델이 사라지지 않게)
const SHARED = new Set(['czMine', 'czMineAt']);
try {
  addEventListener('storage', e => {
    if (e.key !== KEY || e.newValue == null) return; let o; try { o = JSON.parse(e.newValue) || {}; } catch (_) { return; }
    for (const k of SHARED) if (!dirty.has(k) && k in o && JSON.stringify(o[k]) !== JSON.stringify(data[k])) { data[k] = o[k]; subs.forEach(f => f(k, o[k])); }
  });
} catch (_) { /* 창이 없는 곳 (시험) */ }
export const settings = {
  get: k => data[k],
  all: () => ({ ...data }),   // 백업에 넣을 때 (core/setpack.js가 비밀을 빼요)
  set(k, v) {
    data[k] = v; dirty.add(k); touched.add(k);
    save();
    subs.forEach(f => f(k, v));
  },
  // 다른 탭이 그사이 디스크에 적은 값을 이 탭에도 읽어 와요 (이 탭에서 바꾸고 아직 못 적은 칸은 그대로). 기록을 고치기 전에 써요 (검수 9)
  fresh(...ks) { const disk = readDisk(); for (const k of ks) if (!dirty.has(k) && k in disk) data[k] = disk[k]; },
  failed: () => !!failing,   // 지난번에 설정 칸에 못 적었는지 (저장 공간이 꽉 참)
  unsaved: k => dirty.has(k),   // 이 칸을 바꾼 뒤 아직 설정 칸에 못 적었는지 (꽉 차서)
  // 한 벌 더 적는 곳을 이어요 (core/setkeep.js). 적을 것이 남아 있으면 바로 적고, 다 적을 때까지 기다리는 Promise를 돌려줘요
  mirrorTo(f) { mirrorFn = f; if (mirrorOut) mirrorNow(); },
  flush() { if (dirty.size) save(); if (!mirrorOut) mirrorOut = { ...data, ...readDisk(), __at: stamp || +readDisk().__at || 0 }; return mirrorNow(); },
  diskAt: () => loadAt,
  // 한 벌 더 적어 둔 것이 더 새것일 때 그 값으로 되살려요 → 바뀐 칸 이름들. 이번 실행에서 바꾼 칸은 건너뛰어요. over(k)가 참인 칸은 그래도 바꿔요 (백업 되살리기)
  adopt(o, over) {
    const out = [];
    for (const [k, v] of Object.entries(o || {})) { if (k === '__at' || OLD_KEY.test(k) || (touched.has(k) && !(over && over(k))) || JSON.stringify(v) === JSON.stringify(data[k])) continue; data[k] = v; dirty.add(k); out.push(k); }
    if (out.length) { save(); out.forEach(k => subs.forEach(f => f(k, data[k]))); }
    return out;
  },
  on(f) { subs.add(f); return () => subs.delete(f); },
  onFail(f) { fails.add(f); if (failing && !failNoted) { failNoted = true; const e = failing; setTimeout(() => f(e)); } },   // 설정을 디스크에 못 적었을 때 한 번 알려 줘요 (main.js가 알림을 띄워요). 듣기 전에 못 적었어도 알려요
  defaults: DEFAULTS,
};
