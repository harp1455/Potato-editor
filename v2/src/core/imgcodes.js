// 이미지 코드 폴더 정리: 캐릭터 채팅의 이미지 코드(01~97)를 폴더(영문 코드)로 나누고, 프롬프트와 파일 이름을 그 체계에 맞춰요.
// 화면·R2와 따로인 계산만 여기 있어요 (지침서: docs/pote-studio-image-folder-spec.md). 지키는 것:
// - 확정한 번호는 바뀌지 않아요. 옮기거나 지워 생긴 빈 번호는 비워 두고, 새 에셋에도 다시 주지 않아요 (그 폴더에서 쓴 가장 큰 번호 + 1).
// - 폴더 코드는 사용자가 정해요. 자동 배정은 코드표가 없을 때의 제안일 뿐이에요.
// - 프롬프트에는 'A/01'처럼 쓰지 않아요. '# A 코드(감정표현)' 머리말 아래에 '01=무표정'처럼 번호만 써요.
import { byName } from './files.js';
import { pool, TYPES, extOfKey, R2Error } from './r2.js';

export const CODE_RE = /^[A-Z][A-Z0-9]{0,5}$/;
const HEAD_RE = /^#{1,6}\s*([A-Z][A-Z0-9]{0,5})\s*코드\s*(?:\((.*)\))?\s*$/;   // 폴더 머리말: # A 코드(감정표현)
const LIST_RE = /^\s*-?\s*\d{2,3}\s*=/, ANY_HEAD = /^\s*#{1,6}\s*\S/;
const ADDR_TIDY = /!\[\]\(([^(){}]*)\{([^}]+)\}\/\{([^}]+)\}([^)]*)\)/, ADDR_FLAT = /!\[\]\(([^(){}]*)\{([^}]+)\}([^)]*)\)/;
const RANGE_FLAT = /\d{2,3}\s*~\s*\d{2,3}/, RANGE_ONE = '[A-Z][A-Z0-9]{0,5}\\s+\\d{2,3}(?:[~·]\\d{2,3})*', RANGE_TIDY = new RegExp(RANGE_ONE + '(?:,\\s*' + RANGE_ONE + ')*');
export const DESC = '{분류}=머리말의 영문 코드, ';
export const len16 = s => String(s).length;   // 글자 수는 늘 UTF-16 기준
export const pad = n => (n < 100 ? String(n).padStart(2, '0') : String(n));
let seq = 0; const uid = p => p + Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 6);
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---- 내 코드 규칙 (머리말 낱말 → 코드). 위에서부터 먼저 맞는 것 ----
export const RULES0 = [
  { words: '감정, 표정', code: 'A', name: '감정표현' },
  { words: '수음, 자위', code: 'H', name: '수음' },
  { words: '피삽입, 당하는, 바텀', code: 'B', name: '' },
  { words: '삽입주체, 하는 쪽, 탑', code: 'T', name: '' },
  { words: '♀, 여성, 여자', code: 'W', name: '' },
];
export const EMO0 = '무표정, 비웃음, 발끈, 웃음, 울상, 역겨움, 불편, 속쓰림, 짜증, 경멸, 분노, 부끄, 삐짐, 한숨, 당황, 놀람, 의문, 메롱, 쑥스, 심통, 우쭐, 슬픔, 기쁨, 미소, 눈물, 화남, 흥분';
const words = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
export const ruleFor = (name, rules = RULES0) => rules.find(r => words(r.words).some(w => name.includes(w))) || null;
// 아직 안 쓴 다음 글자 (I, O는 숫자와 헷갈려서 빼요)
export function freeCode(used) { for (const c of 'ABCDEFGHJKLMNPQRSTUVWXYZ') if (!used.has(c)) return c; for (let n = 2; ; n++) for (const c of 'ABCDEFGHJKLMNPQRSTUVWXYZ') if (!used.has(c + n)) return c + n; }

// ---- 코드표 ----
// t = { v, id, name, prefix, suffix, slot('분류'), ph('상황'), head('#'), r2: { pf, dir }, src(마지막 프롬프트 원문),
//       folders: [{ id, code, name, last(지금까지 쓴 가장 큰 번호), ok(확정된 코드 또는 '') }], dead: [쓰였다가 사라진 코드],
//       assets: [{ id, label, folder(폴더 id), cur: { code, n } | null(확정된 주소), gone, hist: ['04', 'A/02'], up: 'no' | 'yes' | 'redo', upAt, old(첫 정리의 옛 번호) }],
//       rounds: [{ at, changes: [{ type, id, label, from, to }], out }] }
export const newTable = (name = '새 작품') => ({ v: 1, id: uid('ct'), name, prefix: '', suffix: '', slot: '분류', ph: '상황', head: '#', r2: { pf: '', dir: '' }, src: '', folders: [], dead: [], assets: [], rounds: [] });
export const folderOf = (t, id) => t.folders.find(f => f.id === id) || null;
export const addrOf = (t, a) => (a.cur ? a.cur.code + '/' + pad(a.cur.n) : '');
export function addFolder(t, code, name, at = -1) {
  const f = { id: uid('cf'), code, name: name || '', last: 0, ok: '' };
  if (at < 0 || at > t.folders.length) t.folders.push(f); else t.folders.splice(at, 0, f);
  return f;
}
export function addAsset(t, folderId, label, extra = {}) { const a = { id: uid('ca'), label: String(label || '').trim(), folder: folderId, cur: null, gone: false, hist: [], up: 'no', ...extra }; t.assets.push(a); return a; }
// 코드가 쓸 수 있는지: 모양, 겹침, 예전에 다른 폴더가 쓰던 코드
export function codeProblem(t, code, self = null) {
  if (!CODE_RE.test(code)) return '코드는 영어 대문자로 시작하고, 대문자와 숫자로 6자까지예요.';
  if (t.folders.some(f => f !== self && f.code === code)) return '같은 코드를 쓰는 폴더가 이미 있어요.';
  if (t.dead.includes(code) && !(self && self.ok === code)) return '예전에 다른 폴더가 쓰던 코드예요. 옛 주소와 겹치지 않게 다른 코드를 써 주세요.';
  return '';
}
// 아직 확정하지 않은 변경들. 에셋: add(새로) | move(옮김) | del(지움), 폴더: code(코드 고침)
export function pending(t) {
  const out = [];
  for (const f of t.folders) if (f.ok && f.ok !== f.code) out.push({ type: 'code', folder: f, from: f.ok, to: f.code, n: t.assets.filter(a => a.cur && !a.gone && a.cur.code === f.ok).length });
  for (const a of t.assets) {
    const f = folderOf(t, a.folder);
    if (a.gone) { if (a.cur && !a.goneOk) out.push({ type: 'del', asset: a }); }
    else if (!a.cur) out.push({ type: 'add', asset: a });
    else if (f && a.cur.code !== (f.ok || f.code)) out.push({ type: 'move', asset: a });
  }
  return out;
}
// 화면에 보일 주소. 확정된 것은 그대로, 임시는 예상 번호 (편집하는 동안 바뀔 수 있어요)
export function preview(t) {
  const next = new Map(t.folders.map(f => [f.id, f.last])), out = new Map();
  for (const a of t.assets) {
    if (a.gone) continue;
    const f = folderOf(t, a.folder); if (!f) continue;
    if (a.cur && a.cur.code === (f.ok || f.code)) out.set(a.id, { code: f.code, n: a.cur.n, temp: false });
  }
  for (const a of t.assets) {
    if (a.gone || out.has(a.id)) continue;
    const f = folderOf(t, a.folder); if (!f) continue;
    const n = next.get(f.id) + 1; next.set(f.id, n); out.set(a.id, { code: f.code, n, temp: true });
  }
  return out;
}
// 확정: 임시 변경을 한 회차로 묶어 번호를 고정해요. 결과 = 그 회차 (바뀐 것이 없으면 null)
export function confirm(t) {
  const bad = t.assets.find(a => !a.gone && !a.cur && !a.label); if (bad) throw new Error('이름이 빈 에셋이 있어요. 이름을 적은 뒤 확정해 주세요.');
  for (const f of t.folders) { const p = codeProblem(t, f.code, f); if (p) throw new Error(`폴더 '${f.code}': ${p}`); }
  const pv = preview(t), changes = [];
  for (const f of t.folders) {
    if (f.ok && f.ok !== f.code) {   // 폴더 코드 고침: 번호는 그대로, 그 폴더의 주소가 전부 바뀌어요
      for (const a of t.assets) if (a.cur && !a.gone && a.cur.code === f.ok && a.folder === f.id) { const from = addrOf(t, a); a.hist.push(from); a.cur = { code: f.code, n: a.cur.n }; a.up = 'redo'; changes.push({ type: 'code', id: a.id, label: a.label, from, to: addrOf(t, a) }); }
      t.dead.push(f.ok);
    }
    f.ok = f.code;
  }
  for (const a of t.assets) {
    if (a.gone) { if (a.cur && !a.goneOk) { a.goneOk = true; changes.push({ type: 'del', id: a.id, label: a.label, from: addrOf(t, a), to: '' }); } continue; }
    const p = pv.get(a.id); if (!p || !p.temp) continue;
    const f = folderOf(t, a.folder), from = addrOf(t, a) || (a.old ? pad(a.old) : '');
    if (a.cur) a.hist.push(addrOf(t, a));
    a.cur = { code: f.code, n: p.n }; f.last = Math.max(f.last, p.n); a.up = 'no';
    changes.push({ type: from && a.hist.length && a.hist.at(-1).includes('/') ? 'move' : 'add', id: a.id, label: a.label, from, to: addrOf(t, a) });
  }
  t.assets = t.assets.filter(a => !(a.gone && !a.cur));   // 확정 전에 만들었다 지운 것은 흔적 없이
  for (const f of [...t.folders]) if (f.drop && !t.assets.some(a => a.folder === f.id && !a.gone)) { if (f.ok) { t.dead.push(f.ok); (t.gone = t.gone || []).push({ code: f.ok, name: f.name, last: f.last }); } t.folders.splice(t.folders.indexOf(f), 1); }
  if (!changes.length) return null;
  const round = { at: Date.now(), changes, out: false }; t.rounds.push(round); return round;
}
// 확정한 뒤 지운 폴더 되살리기: 같은 코드로, 쓰던 번호 다음부터 이어서 (빈 번호는 그대로 비어 있어요)
export function restoreFolder(t, code) {
  const g = (t.gone || []).find(x => x.code === code); if (!g || t.folders.some(f => f.code === code)) return null;
  t.gone = t.gone.filter(x => x !== g); t.dead = t.dead.filter(c => c !== code);
  const f = addFolder(t, g.code, g.name); f.last = g.last; f.ok = g.code; return f;
}
// 임시 에셋의 순서 바꾸기: id를 before 앞으로 (before가 없으면 맨 뒤). 확정된 에셋은 번호가 고정이라 옮기지 않아요
export function reorder(t, id, before) {
  const a = t.assets.find(x => x.id === id); if (!a || a.cur || id === before) return false;
  t.assets.splice(t.assets.indexOf(a), 1);
  const i = before ? t.assets.findIndex(x => x.id === before) : -1;
  if (i < 0) t.assets.push(a); else t.assets.splice(i, 0, a);
  return true;
}
// 그림들의 확장자 종류 (섞였는지 알리려고). names = 파일 이름들 → ['png', 'webp']
export const extKinds = names => [...new Set(names.map(n => ((String(n).match(/\.([A-Za-z0-9]{1,5})$/) || [])[1] || '').toLowerCase().replace('jpeg', 'jpg')).filter(Boolean))].sort();
// 에셋 옮기기·지우기·되살리기 (확정 전까지는 임시)
export function moveAssets(t, ids, folderId) { const s = new Set(ids); for (const a of t.assets) if (s.has(a.id) && !a.gone) a.folder = folderId; }
export function dropAssets(t, ids) { const s = new Set(ids); for (const a of t.assets) if (s.has(a.id)) a.gone = true; t.assets = t.assets.filter(a => !(a.gone && !a.cur)); }
// 임시 변경 모두 취소: 확정된 상태로 되돌려요
export function revert(t) {
  t.assets = t.assets.filter(a => a.cur);
  for (const f of t.folders) if (f.ok) { f.code = f.ok; f.drop = false; }
  t.folders = t.folders.filter(f => f.ok);
  for (const a of t.assets) { if (a.gone && !a.goneOk) a.gone = false; const f = t.folders.find(x => x.ok === a.cur.code); if (f) a.folder = f.id; }
}
// 빈 번호: 폴더마다 쓰였다가 비게 된 번호와 그 번호를 쓰던 에셋 이름
export function holes(t) {
  const out = [];
  for (const f of t.folders) {
    const used = new Set(t.assets.filter(a => a.cur && !a.gone && a.cur.code === f.code).map(a => a.cur.n));
    for (let n = 1; n <= f.last; n++) if (!used.has(n)) { const who = t.assets.find(a => a.hist.includes(f.code + '/' + pad(n)) || (a.gone && a.cur && a.cur.code === f.code && a.cur.n === n)); out.push({ code: f.code, n, label: who ? who.label : '' }); }
  }
  return out;
}

// ---- 프롬프트 읽기 ----
function items(line) {
  return line.replace(/^\s*-\s*/, '').split(/,\s*(?=\d{2,3}\s*=)/).map(s => s.match(/^\s*(\d{2,3})\s*=\s*(.*?)[\s,]*$/)).filter(Boolean).map(m => ({ n: +m[1], label: m[2] }));
}
// 결과 { kind: 'tidy' | 'flat' | 'none', lines, addr: { at, prefix, slot, ph, suffix } | null, block: [처음, 끝] | null, title(줄 번호 또는 -1),
//        groups: [{ name, code, items: [{ n, label }] }], keep: [블록 안의 그 밖의 줄], range(줄 번호 또는 -1), errors: [] }
export function parsePrompt(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n'), errors = [];
  const tidy = lines.some(l => HEAD_RE.test(l)), isList = i => LIST_RE.test(lines[i]);
  const first = lines.findIndex((l, i) => isList(i));
  let addr = null;
  for (let i = 0; i < lines.length && !addr; i++) {
    const a = lines[i].match(ADDR_TIDY), b = a ? null : lines[i].match(ADDR_FLAT);
    if (a) addr = { at: i, prefix: a[1], slot: a[2], ph: a[3], suffix: a[4], tidy: true };
    else if (b) addr = { at: i, prefix: b[1], slot: '', ph: b[2], suffix: b[3], tidy: false };
  }
  if (first < 0) return { kind: 'none', lines, addr, block: null, title: -1, groups: [], keep: [], range: -1, errors };
  let last = first; for (let i = first; i < lines.length; i++) if (isList(i)) last = i;
  // 첫 목록 줄 위에 이어진 머리말들
  let top = first; while (top > 0 && ANY_HEAD.test(lines[top - 1])) top--;
  const heads = []; for (let i = top; i < first; i++) heads.push(i);
  let title = -1, start = first, groups = [], cur = null;
  const open = (name, code = '') => { cur = { name, code, items: [] }; groups.push(cur); };
  const plain = i => lines[i].replace(/^\s*#{1,6}\s*/, '').trim();
  if (tidy) {
    const own = heads.filter(i => !HEAD_RE.test(lines[i])); if (own.length) title = own[0];
    start = heads.length ? heads[0] : first;
  } else if (heads.length) {
    title = heads[0]; start = heads[0];
    open(heads.length >= 2 ? plain(heads.at(-1)) : '기본');
  } else open('기본');
  let range = -1;
  for (let i = last + 1; i <= last + 3 && i < lines.length; i++) if ((tidy ? RANGE_TIDY : RANGE_FLAT).test(lines[i])) { range = i; break; }
  const end = range >= 0 ? range : last, keep = [];
  for (let i = tidy ? start : first; i <= end; i++) {
    if (i === title || i === range) continue;
    const m = lines[i].match(HEAD_RE);
    if (tidy && m) open(m[2] || '', m[1]);
    else if (isList(i)) { if (!cur) open('기본'); cur.items.push(...items(lines[i])); }
    else if (!tidy && ANY_HEAD.test(lines[i])) open(plain(i));
    else if (lines[i].trim()) keep.push(lines[i]);
  }
  groups = groups.filter(g => g.items.length || g.code);
  const seen = new Set();
  for (const g of groups) for (const it of g.items) { const k = (tidy ? g.code + '/' : '') + it.n; if (seen.has(k)) errors.push(`${tidy ? g.code + ' 폴더의 ' : ''}${pad(it.n)}번이 두 번 나와요.`); seen.add(k); }
  if (!addr) errors.push('주소 형식 줄(![](주소/{상황}))을 찾지 못했어요. 주소 앞부분을 직접 적어 주세요.');
  return { kind: tidy ? 'tidy' : 'flat', lines, addr, block: [start, end], title, groups, keep, range, errors };
}
// 첫 정리: 한 줄 번호 프롬프트 → 코드표 제안 (전부 임시. 확정 전까지 마음대로 고쳐요)
export function fromFlat(p, { rules = RULES0, emo = EMO0, name = '' } = {}) {
  const t = newTable(name || '새 작품'), used = new Set(), E = new Set(words(emo)), kept = new Set(rules.map(r => r.code));   // 규칙에 있는 코드는 다른 묶음에 주지 않아요
  if (p.addr) { t.prefix = p.addr.prefix; t.suffix = p.addr.suffix; t.ph = p.addr.ph; }
  const make = (label, code, nm) => { let c = code && !used.has(code) ? code : freeCode(new Set([...used, ...kept])); used.add(c); return addFolder(t, c, nm || label); };
  const taken = new Set(p.groups.map(g => (ruleFor(g.name, rules) || {}).code).filter(Boolean));
  for (const g of p.groups) {
    if (g.name === '기본') {
      const a = g.items.filter(x => E.has(x.label)), b = g.items.filter(x => !E.has(x.label));
      if (a.length && b.length) {
        const fa = make('감정표현', 'A', '감정표현'), fb = make('상황', taken.has('S') ? '' : 'S', '상황');
        for (const x of g.items) addAsset(t, E.has(x.label) ? fa.id : fb.id, x.label, { old: x.n });
      } else { const f = a.length ? make('감정표현', 'A', '감정표현') : make('상황', 'S', '상황'); for (const x of g.items) addAsset(t, f.id, x.label, { old: x.n }); }
      continue;
    }
    const r = ruleFor(g.name, rules), f = make(g.name, r ? r.code : '', r && r.name ? r.name : g.name);
    for (const x of g.items) addAsset(t, f.id, x.label, { old: x.n });
  }
  t.assets.sort((x, y) => x.old - y.old);
  return t;
}
// 이어서 작업: 정리된 프롬프트를 코드표와 맞춰요. t가 없으면 프롬프트만으로 코드표를 되살려요.
// opt.labels: 이름이 다를 때 'prompt'(프롬프트 쪽을 따름, 기본) | 'table'(코드표 그대로), opt.missing: 프롬프트에 없는 에셋을 'keep'(그대로, 기본) | 'drop'(삭제 예정으로)
// 결과 { table, notes: [알릴 것], errors: [막을 것], fresh(코드표를 새로 되살렸는지), diff: { labels: [{ addr, was, now }], lost: [{ addr, label }] } }
export function syncTidy(p, t = null, name = '', opt = {}) {
  const notes = [], errors = [], fresh = !t;
  if (!t) { t = newTable(name || '새 작품'); }
  if (p.addr) { if (fresh || !t.prefix) t.prefix = p.addr.prefix; if (fresh) t.suffix = p.addr.suffix; t.slot = p.addr.slot || t.slot; t.ph = p.addr.ph || t.ph; }
  const hm = p.lines.map(l => l.match(HEAD_RE) && l.match(/^#+/)[0]).find(Boolean); if (hm) t.head = hm;
  const added = [], diff = { labels: [], lost: [] };
  for (const g of p.groups) {
    let f = t.folders.find(x => x.code === g.code);
    if (!f) { const bad = codeProblem(t, g.code); if (bad && !fresh) { errors.push(`폴더 '${g.code}': ${bad}`); continue; } f = addFolder(t, g.code, g.name); f.ok = g.code; if (!fresh) notes.push(`새 폴더 '${g.code} 코드(${g.name})'를 받아들였어요.`); }
    else if (g.name && f.name !== g.name) { notes.push(`폴더 ${f.code}의 이름을 '${g.name}'(으)로 고쳤어요.`); f.name = g.name; }
    for (const it of g.items) {
      const a = t.assets.find(x => x.cur && !x.gone && x.cur.code === f.code && x.cur.n === it.n);
      if (a) { if (a.label !== it.label) { diff.labels.push({ addr: f.code + '/' + pad(it.n), was: a.label, now: it.label }); if (opt.labels === 'table') notes.push(`${f.code}/${pad(it.n)}의 이름은 코드표의 '${a.label}' 그대로 뒀어요.`); else { notes.push(`${f.code}/${pad(it.n)}의 이름을 '${a.label}'에서 '${it.label}'(으)로 고쳤어요.`); a.label = it.label; } } continue; }
      if (!fresh && it.n <= f.last) { errors.push(`${f.code}/${pad(it.n)}=${it.label}: 예전에 쓰였던 빈 번호예요. 빈 번호는 다시 쓰지 않아요. 이 줄을 빼고, 화면에서 새 에셋으로 추가하면 ${pad(f.last + 1)}번을 받아요.`); continue; }
      const x = addAsset(t, f.id, it.label, { cur: { code: f.code, n: it.n }, up: fresh ? 'yes' : 'no' }); added.push(x);
    }
    f.last = Math.max(f.last, ...t.assets.filter(a => a.cur && a.cur.code === f.code).map(a => a.cur.n));
  }
  if (!fresh) {
    const inP = new Set(p.groups.flatMap(g => g.items.map(it => g.code + '/' + it.n)));
    const lost = t.assets.filter(a => a.cur && !a.gone && !inP.has(a.cur.code + '/' + a.cur.n));
    diff.lost = lost.map(a => ({ addr: addrOf(t, a), label: a.label }));
    if (lost.length && opt.missing === 'drop') { for (const a of lost) a.gone = true; notes.push(`프롬프트에 없는 에셋 ${lost.length}개를 삭제 예정으로 뒀어요. 확정하면 목록에서 빠지고 번호는 비게 돼요.`); }
    else if (lost.length) notes.push(`코드표에는 있는데 붙여넣은 프롬프트에 없는 에셋 ${lost.length}개는 그대로 뒀어요 (${lost.slice(0, 5).map(a => addrOf(t, a) + '=' + a.label).join(', ')}${lost.length > 5 ? ' …' : ''}). 지우려면 화면에서 지워 주세요.`);
    if (added.length) { t.rounds.push({ at: Date.now(), out: false, changes: added.map(a => ({ type: 'add', id: a.id, label: a.label, from: '', to: addrOf(t, a) })) }); notes.push(`프롬프트에 손으로 더한 에셋 ${added.length}개를 새 에셋으로 받아들였어요.`); }
  } else {
    const h = holes(t); notes.push('저장된 코드표가 없어서 프롬프트에서 되살렸어요. 예전에 지운 번호는 알 수 없어요. 빈 번호가 있었다면 코드표 파일을 가져와 주세요.' + (h.length ? ` 목록에서 건너뛴 번호 ${h.length}개는 빈 번호로 적어 뒀어요.` : ''));
  }
  return { table: t, notes, errors, fresh, diff };
}

// ---- 프롬프트 쓰기 ----
// 범위 글: 이어진 번호는 01~04, 빈 번호가 있으면 01·03~05
export function rangeText(nums) {
  const s = [...new Set(nums)].sort((a, b) => a - b), out = [];
  for (let i = 0; i < s.length;) { let j = i; while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++; out.push(i === j ? pad(s[i]) : pad(s[i]) + '~' + pad(s[j])); i = j + 1; }
  return out.join('·');
}
// 목록에 쓸 폴더들 [{ f, list: [{ a, n }] }]. draft = 임시 에셋도 예상 번호로 (미리보기)
export function listing(t, draft = false) {
  const pv = draft ? preview(t) : null, out = [];
  for (const f of t.folders) {
    const list = [];
    for (const a of t.assets) {
      if (a.gone) continue;
      if (draft) { const p = pv.get(a.id); if (p && a.folder === f.id) list.push({ a, n: p.n }); }
      else if (a.cur && a.cur.code === (f.ok || f.code)) list.push({ a, n: a.cur.n });
    }
    list.sort((x, y) => x.n - y.n);
    if (list.length) out.push({ f, code: draft ? f.code : (f.ok || f.code), list });
  }
  return out;
}
const digitsText = L => (L.some(g => g.list.some(x => x.n > 99)) ? '2~3자리 숫자' : '2자리 숫자');
function blockLines(t, L, skip) {
  const out = [];
  for (const g of L) { const l = g.list.filter(x => !skip || !skip.has(x.a.id)); if (!l.length) continue; out.push(`${t.head} ${g.code} 코드${g.f.name ? `(${g.f.name})` : ''}`); out.push(l.map(x => pad(x.n) + '=' + x.a.label).join(', ')); }
  return out;
}
const rangeAll = (L, skip) => L.map(g => ({ g, l: g.list.filter(x => !skip || !skip.has(x.a.id)) })).filter(x => x.l.length).map(x => x.g.code + ' ' + rangeText(x.l.map(y => y.n))).join(', ');
// 새 작품의 틀 (붙여넣은 프롬프트가 없을 때)
export const FRAME0 = '-형식: `![]({주소})`{분류}=머리말의 영문 코드, {상황}코드={자리}\n## {{상황}}코드분류\n{목록}\n-코드범위고정:{범위}/범위 내에서만 선택/이 목록에 없는 숫자는 절대 생성 금지';
// 새 프롬프트. opt.draft = 임시 에셋도 넣기(미리보기), opt.skip = 뺄 에셋 id들, opt.frame = 새 작품의 틀, opt.fix = 목록 밖 옛 주소도 바꾸기(기본 켬) 또는 켤 것만 담은 Set
export function buildPrompt(t, opt = {}) {
  const L = listing(t, !!opt.draft), skip = opt.skip || null, body = blockLines(t, L, skip), range = rangeAll(L, skip), digits = digitsText(L);
  const url = `${t.prefix}{${t.slot}}/{${t.ph}}${t.suffix}`;
  if (!t.src || parsePrompt(t.src).kind === 'none') {
    return (opt.frame || FRAME0).replace(/\{\{상황\}\}/g, '\u0000').replace(/\{분류\}/g, t.slot).replace(/\{상황\}/g, t.ph).replace(/\{자리\}/g, digits).replace(/\u0000/g, '{' + t.ph + '}')
      .replace(/\{주소\}/g, () => url).replace('{목록}', () => body.join('\n')).replace('{범위}', () => range);
  }
  const p = parsePrompt(t.src), lines = [...p.lines];
  if (p.range >= 0) lines[p.range] = lines[p.range].replace(p.kind === 'tidy' ? RANGE_TIDY : RANGE_FLAT, range);
  if (p.addr) {
    let l = lines[p.addr.at];
    l = l.replace(p.addr.tidy ? ADDR_TIDY : ADDR_FLAT, `![](${url})`);
    if (p.addr.tidy) l = l.replace(/\d(?:~\d)?자리\s*숫자/, digits);
    else if (/\d자리\s*숫자/.test(l)) l = l.replace(/([^\s,`)(]*=\s*)?\d자리\s*숫자/, (m, a) => `${t.slot}=머리말의 영문 코드, ${a || ''}${digits}`);
    else l += ` ${t.slot}=머리말의 영문 코드, ${t.ph}코드=${digits}`;
    lines[p.addr.at] = l;
  }
  const [a, b] = p.block, mid = [...(p.title >= 0 ? [lines[p.title]] : []), ...body, ...p.keep, ...(p.range >= 0 ? [lines[p.range]] : [])];
  let head = lines.slice(0, a), tail = lines.slice(b + 1);
  if (opt.fix !== false) {   // 목록 밖의 온전한 옛 주소만 바꿔요. 그 밖에는 한 글자도 건드리지 않아요
    const on = opt.fix instanceof Set ? opt.fix : null, fixPart = (part, base) => part.map((line, i) => (base + i === (p.addr && p.addr.at) ? line : applyAddrs(line, findAddrs(line, t).filter(h => !on || on.has(base + i)))));
    head = fixPart(head, 0); tail = fixPart(tail, b + 1);
  }
  return [...head, ...mid, ...tail].join('\n');
}
// 목록 밖에서 바뀔 옛 주소들 [{ line(줄 번호), from, to }] 과, 주소 없이 두 자리 숫자만 있는 줄 수
export function outside(t) {
  if (!t.src) return { hits: [], bare: 0 };
  const p = parsePrompt(t.src); if (!p.block) return { hits: [], bare: 0 };
  const hits = []; let bare = 0;
  p.lines.forEach((line, i) => {
    if ((i >= p.block[0] && i <= p.block[1]) || (p.addr && i === p.addr.at)) return;
    const h = findAddrs(line, t); for (const x of h) hits.push({ line: i, from: x.from, to: x.to, gone: x.gone });
    if (!h.length && p.kind === 'flat' && /(^|[^\d])\d{2}([^\d]|$)/.test(line)) bare++;
  });
  return { hits, bare };
}

// ---- 옛 주소 → 지금 주소 ----
const relKey = s => { const m = String(s).match(/^(?:([A-Z][A-Z0-9]{0,5})\/)?(\d{1,3})$/); return m ? (m[1] || '') + '/' + +m[2] : ''; };
// 글 안의 옛 주소 찾기 → [{ at, len, from, to, gone }] (to가 ''이면 지워진 에셋이라 바꾸지 않아요)
export function findAddrs(text, t) {
  if (!t.prefix) return [];
  const map = new Map();
  for (const a of t.assets) { if (!a.cur) continue; for (const hst of [...a.hist, ...(a.old ? [pad(a.old)] : [])]) map.set(relKey(hst), a); }
  for (const a of t.assets) if (a.cur && !a.gone) map.delete(relKey(addrOf(t, a)));   // 지금 주소는 그대로
  const bases = [...new Set([t.prefix, ...(t.oldPrefixes || [])])], out = [];
  for (const base of bases) {
    const re = new RegExp(esc(base) + '((?:[A-Z][A-Z0-9]{0,5}/)?\\d{1,3})(\\.[A-Za-z0-9]{2,5})?(?![A-Za-z0-9/])', 'g'); let m;
    while ((m = re.exec(text))) {
      const a = map.get(relKey(m[1])); if (!a) continue;
      out.push({ at: m.index, len: m[0].length, from: m[0], to: a.gone ? '' : t.prefix + addrOf(t, a) + t.suffix, gone: !!a.gone });
    }
  }
  return out.sort((x, y) => x.at - y.at);
}
export function applyAddrs(text, hits) { let out = text; for (const x of [...hits].sort((a, b) => b.at - a.at)) if (x.to) out = out.slice(0, x.at) + x.to + out.slice(x.at + x.len); return out; }

// ---- 파일 이름 맞추기 ----
const TAILS = [/[_\-\s.]?v\d+$/i, /\s*\(\d+\)$/, /[_\-\s]?copy(\s*\d+)?$/i, /\s*-?\s*복사본(\s*\d+)?$/, /[_\-\s]?(final|최종|수정)\d*$/i];
export const stem = name => String(name).replace(/\.[A-Za-z0-9]{1,5}$/, '');
// 파일 이름에서 옛 번호 읽기: 판·복사본 꼬리를 뗀 뒤 마지막 숫자 묶음 (DH_01_v2.png → 1). 못 읽으면 0
export function fileNumber(name) {
  let s = stem(name), again = true;
  while (again) { again = false; for (const re of TAILS) { const x = s.replace(re, ''); if (x !== s && x) { s = x; again = true; } } }
  const g = s.match(/\d+/g); return g && g.at(-1).length <= 3 ? +g.at(-1) : 0;
}
// files = [{ name, dir }] → { by: Map(에셋 id → [파일]), lost: [못 맞춘 파일] }. 폴더 구조(코드/번호) 먼저, 그다음 옛 번호
export function matchFiles(t, files) {
  const by = new Map(), lost = [], addr = new Map(), old = new Map();
  for (const a of t.assets) { if (a.gone) continue; if (a.cur) addr.set(relKey(addrOf(t, a)), a); for (const hst of a.hist) if (hst.includes('/') && !addr.has(relKey(hst))) addr.set(relKey(hst), a); if (a.old) old.set(a.old, a); for (const hst of a.hist) if (!hst.includes('/')) old.set(+hst, a); }
  for (const f of files) {
    const dir = String(f.dir || '').split('/').filter(Boolean).pop() || '', s = stem(f.name);
    let a = CODE_RE.test(dir) && /^\d{1,3}$/.test(s) ? addr.get(dir + '/' + +s) : null;
    if (!a) { const n = fileNumber(f.name); a = n ? old.get(n) : null; }
    if (a) by.set(a.id, [...(by.get(a.id) || []), f]); else lost.push(f);
  }
  return { by, lost };
}
// 그림들로 새 작품 시작: 하위 폴더 하나가 폴더 하나, 그림 하나가 임시 에셋 하나 (이름이 숫자뿐이면 이름을 비워 둬요)
export function fromFiles(files, { rules = RULES0, name = '' } = {}) {
  const t = newTable(name || '새 작품'), used = new Set(), by = new Map(), map = new Map(), kept = new Set(rules.map(r => r.code));
  const sorted = [...files].sort((a, b) => byName(a.dir || '', b.dir || '') || byName(a.name, b.name));
  for (const f of sorted) {
    const dir = String(f.dir || '').split('/').filter(Boolean).pop() || '';
    if (!by.has(dir)) {
      const r = ruleFor(dir, rules); let code = CODE_RE.test(dir) ? dir : r ? r.code : ''; if (!code || used.has(code)) code = freeCode(new Set([...used, ...kept])); used.add(code);
      by.set(dir, addFolder(t, code, CODE_RE.test(dir) ? '' : (r && r.name) || dir));
    }
    const s = stem(f.name), a = addAsset(t, by.get(dir).id, /^\d+$/.test(s) ? '' : s); map.set(a.id, f);
  }
  return { table: t, files: map };
}

// ---- 대응표 ----
const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
export function toCsv(t) {
  const round = new Map(); t.rounds.forEach((r, i) => r.changes.forEach(c => round.set(c.id, { i: i + 1, type: c.type })));
  const rows = [['옛주소', '이름', '새코드', '새주소', '상태', '회차']];
  for (const a of t.assets) {
    if (!a.cur) continue;
    const r = round.get(a.id), was = a.hist.at(-1) || (a.old ? pad(a.old) : ''), state = a.gone ? '삭제' : r && r.i === t.rounds.length ? ({ add: '추가', move: '이동', code: '이동', del: '삭제' })[r.type] : '그대로';
    rows.push([was ? t.prefix + was : '', a.label, a.gone ? '' : addrOf(t, a), a.gone ? '' : t.prefix + addrOf(t, a) + t.suffix, state, r ? r.i : '']);
  }
  return '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
}
// 변경 안내문: 새로 올릴 것과, 목록에서 빠졌지만 R2에 남겨 둘 옛 주소
export function changeNote(t, rows, dir) {
  const keepOld = [];
  for (const a of t.assets) { for (const hst of a.hist) keepOld.push(dir + hst); if (a.gone && a.cur) keepOld.push(dir + addrOf(t, a)); if (a.old && a.cur) keepOld.push(dir + pad(a.old)); }
  return ['[새로 올릴 파일]', ...rows.map(r => r.to + '  ' + r.label), '', '[남겨 둘 옛 주소] R2에서 지우지 마세요. 진행 중인 대화에 옛 주소가 남아 있어요.', ...[...new Set(keepOld)].map(k => '남겨 둘 옛 주소: ' + k)].join('\r\n') + '\r\n';
}

// ---- 올릴 계획 ----
export const dirOfPrefix = prefix => { try { return decodeURIComponent(new URL(prefix).pathname).replace(/^\/+/, ''); } catch (_) { return ''; } };
// only: 'changed'(아직 안 올린 것) | 'all' | 숫자(그 회차 분). local = Map(에셋 id → { name, held(까닭), many(겹친 수) }),
// remote = [{ key, etag }] 작품 폴더 아래 R2의 파일, clash = 'skip' | 'over'
// 결과 rows = [{ id, label, to, how: 'put' | 'copy' | 'hold', from, state: 'wait' | 'skip' | 'hold', why, clash }]
export function planUpload(t, { dir, only = 'changed', local = new Map(), remote = [], clash = 'skip' }) {
  const rows = [], byKey = new Map(remote.map(o => [o.key, o])), bare = new Map(remote.map(o => [o.key.replace(/\.[A-Za-z0-9]{1,5}$/, ''), o]));
  const inRound = typeof only === 'number' ? new Set((t.rounds[only - 1] || { changes: [] }).changes.map(c => c.id)) : null;
  for (const a of t.assets) {
    if (a.gone || !a.cur) continue;
    if (inRound ? !inRound.has(a.id) : only === 'changed' && a.up === 'yes') continue;
    const to = dir + addrOf(t, a) + t.suffix, row = { id: a.id, label: a.label, to, how: 'hold', from: '', state: 'wait', why: '', clash: byKey.has(to), tries: 0 };
    const L = local.get(a.id);
    if (L && L.many > 1) { row.state = 'hold'; row.why = `같은 에셋에 맞는 파일이 ${L.many}개예요. 하나를 골라 주세요`; }
    else if (L && L.held) { row.state = 'hold'; row.why = L.held; }
    else if (L) { row.how = 'put'; row.from = L.name; }
    else {
      const src = [...a.hist].reverse().concat(a.old ? [pad(a.old), String(a.old)] : []).map(hst => byKey.get(dir + hst) || bare.get(dir + hst)).find(o => o && o.key !== to);
      if (src) { row.how = 'copy'; row.from = src.key; row.etag = src.etag || ''; }
      else if (row.clash) { row.state = 'skip'; row.why = '이미 올라가 있어요'; row.have = true; }
      else { row.state = 'hold'; row.why = '올릴 파일이 없어요. 파일을 맞춰 주세요'; }
    }
    if (row.state === 'wait' && row.clash && clash === 'skip') { row.state = 'skip'; row.why = '같은 이름이 이미 있어요'; row.have = true; }
    rows.push(row);
  }
  return rows;
}
export const planSum = rows => ({ all: rows.length, put: rows.filter(r => r.how === 'put' && r.state === 'wait').length, copy: rows.filter(r => r.how === 'copy' && r.state === 'wait').length, skip: rows.filter(r => r.state === 'skip').length, hold: rows.filter(r => r.state === 'hold').length, ok: rows.filter(r => r.state === 'ok').length, fail: rows.filter(r => r.state === 'fail').length, over: rows.filter(r => r.clash && r.state === 'wait').length });
// 올리기. 기다리는 줄(wait)만 해요. blobOf(row) = 올릴 그림(Blob). 안 된 줄은 fail로 남아서 그것만 다시 할 수 있어요. R2에서는 아무것도 지우지 않아요.
export async function runUpload(client, rows, { blobOf, signal, onStep, conc = 3 } = {}) {
  await pool(rows.filter(r => r.state === 'wait'), conc, async r => {
    if (signal && signal.aborted) return;
    r.state = 'run'; r.tries++; if (onStep) onStep(r);
    try {
      if (r.how === 'copy') await client.copy(r.from, r.to, { ifMatch: r.etag, signal });
      else {
        const blob = await blobOf(r); if (!blob) throw new Error('올릴 그림을 읽지 못했어요');
        await client.put(r.to, blob, { type: (blob.type && /^image\//.test(blob.type) ? blob.type : '') || TYPES[extOfKey(r.from)] || TYPES[extOfKey(r.to)] || 'application/octet-stream', ifNone: !r.clash, signal });
        r.outSize = blob.size;
      }
      r.state = 'ok'; r.why = ''; r.at = Date.now();
    } catch (e) {
      if (e instanceof R2Error && e.kind === 'stop') { r.state = 'wait'; r.tries--; }
      else { r.state = 'fail'; r.why = e && e.kind === 'changed' ? 'R2의 원본이 그사이 바뀌었어요' : e && e.kind === 'exists' ? '그사이 같은 이름이 생겼어요' : (e && e.message) || '올리지 못했어요'; }
    }
    if (onStep) onStep(r);
  }, signal);
  return planSum(rows);
}
