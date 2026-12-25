// 효과음 패널: 내장 효과음 글자(8.x에서 가져온 묶음)와 내가 넣은 효과음 팩을 묶음마다 접고 펴며 찾아서, 눌러서 컷 페이지(스티커)나 그림판(효과음 레이어)에 놓아요.
// 내장 묶음은 화면에 같이 실려 있고(#cutSfxPacks) 처음 쓸 때 읽어요. 내가 넣은 팩은 작업과 따로 이 컴퓨터에 남아서(8.x처럼) 모든 작업에서 써요.
// 놓은 그림은 작업의 보이지 않는 그림으로 들어가고, 스티커는 어느 팩의 몇째 글자인지 기억해서 오른쪽에서 먹선·흰 테두리·흰펜으로 바꿀 수 있어요.
import { h, icon } from './dom.js';
import { state, addMedia, idb, uid, emit } from '../core/store.js';
import { settings } from '../core/settings.js';
import { toast, busy, confirmBox } from './overlay.js';
import { jo } from '../core/josa.js';

export const VAR = [['ink', '먹선'], ['outline', '흰 테두리'], ['white', '흰펜']];
let packs = null, mine = null, minePending = null, query = '', cat = '';
const closed = new Set();   // 접어 둔 묶음
function load() {
  if (packs) return packs; packs = [];
  const s = document.getElementById('cutSfxPacks'); if (!s) return packs;
  try { packs = JSON.parse(s.textContent); } catch (_) { packs = []; }
  s.remove(); return packs;
}
// 내가 넣은 팩: 목록은 'sfxp:list', 그림은 'sfxp:팩:번호:모양'으로 저장 공간(작업 밖)에 있어요
const LIST = 'sfxp:list', keyOf = (pk, i, v) => `sfxp:${pk}:${i}:${v}`;
function loadMine() {
  if (mine) return Promise.resolve(mine);
  return minePending || (minePending = idb.get('blobs', LIST).then(v => { mine = Array.isArray(v) ? v : []; return mine; }).catch(() => (mine = [])));
}
const saveMine = () => idb.put('blobs', LIST, mine);
const allPacks = () => [...load(), ...(mine || [])];
export const findPack = async id => { await loadMine(); return allPacks().find(p => p.id === id) || null; };
const variant = () => settings.get('sfxVar') || 'ink';
const wordBlob = async (pk, i, v) => (pk.mine ? idb.get('blobs', keyOf(pk.id, i, v)) : (await fetch(pk.words[i].v[v][0])).blob());
// 고른 모양이 그 글자에 없으면 먹선을 주고, 흰펜·흰 테두리는 스티커 설정(색 입히기·테두리)으로 흉내 내요
const lookOf = (v, want) => (v === want ? {} : want === 'white' ? { tint: '#ffffff' } : want === 'outline' ? { ol: 4, olc: '#ffffff' } : {});
// 그 글자의 그림을 작업에 넣고(이미 넣었으면 그것을) 돌려줘요
async function mediaFor(pk, i, want = variant()) {
  const w = pk.words[i], v = w.v[want] ? want : (w.v.ink ? 'ink' : Object.keys(w.v)[0]), key = `${pk.id}:${i}:${v}`;
  let m = state.project.media.find(x => x.sfx === key);
  if (!m) { const blob = await wordBlob(pk, i, v); if (!blob) throw new Error('효과음 그림을 찾지 못했어요.'); m = await addMedia(new File([blob], `효과음 ${w.t}.${(blob.type.split('/')[1] || 'png')}`, { type: blob.type || 'image/png' }), null, { hidden: true, sfx: key }); }
  return { m, look: lookOf(v, want) };
}
// 컷 작업실은 페이지에 스티커로, 이미지 작업실은 그림판에 효과음 레이어로 (8.x처럼 그림 한 장에 바로). at = 놓을 자리
export async function placeSfx(pkId, i, at) {
  const pk = await findPack(pkId); if (!pk || !pk.words[i]) return; const room = settings.get('room');
  if (room !== 'cut' && room !== 'image') { toast('효과음은 컷 작업실의 페이지나 이미지 작업실의 그림판에 놓아요.'); return; }
  try {
    const want = variant(), { m, look } = await mediaFor(pk, i, want), tag = { ...look, sfx: `${pk.id}|${i}`, sv: want };
    if (room === 'image') { const E = await import('../rooms/imgels.js'); if (!await E.placeSfxPic(m.id, { ...tag, word: pk.words[i].t }, at)) toast('먼저 그림을 열어 주세요.'); return; }
    const cut = await import('../rooms/cut.js'); if (!cut.placeSticker(m.id, at, tag)) toast('먼저 페이지를 만들어 주세요.');
  }
  catch (e) { toast('효과음을 놓지 못했어요. ' + ((e && e.message) || ''), 'err'); }
}
// 놓은 스티커가 어느 팩의 몇째 글자인지 (예전에 놓은 것은 그림에 적어 둔 표로 알아내요)
export function sfxOf(e) {
  let pk, i; if (e.sfx) [pk, i] = String(e.sfx).split('|'); else { const m = state.project.media.find(x => x.id === e.mediaId), k = m && m.sfx && String(m.sfx).split(':'); if (!k || k.length < 3) return null; i = k.at(-2); pk = k.slice(0, -2).join(':'); }
  load(); const p = allPacks().find(x => x.id === pk); if (!p && !mine) loadMine().then(() => emit());
  return p && p.words[+i] && !p.words[+i].off ? { pk: p, i: +i, w: p.words[+i], want: e.sv || (state.project.media.find(x => x.id === e.mediaId) || {}).sfx?.split(':').at(-1) || 'ink' } : null;
}
// 놓은 효과음의 모양 바꾸기: 가운데와 그림 화소 배율은 그대로, 흉내 낸 색·테두리는 새 모양에 맞게
export async function switchSfx(e, want) {
  const s = sfxOf(e); if (!s) return false; const m0 = state.project.media.find(x => x.id === e.mediaId), { m, look } = await mediaFor(s.pk, s.i, want), k = m0 ? e.w / m0.w : e.w / m.w, cx = e.x + e.w / 2, cy = e.y + e.h / 2;
  delete e.tint; delete e.ol; delete e.olc; Object.assign(e, look, { mediaId: m.id, sfx: `${s.pk.id}|${s.i}`, sv: want, w: Math.round(m.w * k), h: Math.round(m.h * k) }); e.x = Math.round(cx - e.w / 2); e.y = Math.round(cy - e.h / 2); return true;
}

// ---- 흰 배경 지우기 (8.x의 whiteToAlpha): 종이에 그린 효과음·흰 바탕 PNG를 배경이 비치는 그림으로 ----
export async function whiteToAlpha(blob) {
  const bmp = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); bmp.close && bmp.close();
  const id = g.getImageData(0, 0, c.width, c.height), d = id.data, hist = new Uint32Array(256), cl = (v, a, b) => Math.max(a, Math.min(b, v));
  for (let i = 0; i < d.length; i += 16) hist[(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0]++;
  let tot = 0; for (const v of hist) tot += v; let acc = 0, wp = 255; for (let l = 255; l >= 0; l--) { acc += hist[l]; if (acc >= tot * 0.3) { wp = l; break; } } wp = cl(wp, 150, 255);   // 가장 밝은 30%를 종이 색으로 봐요
  for (let i = 0; i < d.length; i += 4) {
    const r = Math.min(255, d[i] * 255 / wp), gg = Math.min(255, d[i + 1] * 255 / wp), b = Math.min(255, d[i + 2] * 255 / wp); let al = Math.max(255 - r, 255 - gg, 255 - b) / 255;
    if (al < 0.07) al = 0; else al = Math.min(1, (al - 0.07) / 0.93 * 1.08);
    if (al > 0) { d[i] = cl(255 - (255 - r) / al, 0, 255); d[i + 1] = cl(255 - (255 - gg) / al, 0, 255); d[i + 2] = cl(255 - (255 - b) / al, 0, 255); }
    d[i + 3] = d[i + 3] * al;
  }
  g.putImageData(id, 0, 0); return new Promise(r => c.toBlob(r, 'image/png'));
}
// 투명한 곳이 하나도 없는 그림인지 (흰 배경 PNG·JPG)
async function opaque(blob) { try { const b = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = Math.min(96, b.width); c.height = Math.min(96, b.height); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0, c.width, c.height); b.close && b.close(); const d = g.getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return false; return true; } catch (_) { return false; } }
async function thumbOf(blob) { const b = await createImageBitmap(blob), k = Math.min(1, 140 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k)); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); const wh = [b.width, b.height]; b.close && b.close(); return { th: c.toDataURL('image/png'), wh }; }

// ---- 효과음 팩 넣기 (8.x처럼): ZIP은 index.json의 세 모양(먹선·흰 테두리·흰펜)과 갈래를 읽고, 없으면 PNG·WebP를 폴더 이름을 갈래로 넣어요.
// 낱장 그림은 '내가 넣은 효과음' 묶음에 더해요. white: 투명한 곳이 없는 흰 배경 그림은 배경을 지우고 넣어요
const IMG = /\.(png|webp|jpe?g)$/i, typeOf = n => (/\.webp$/i.test(n) ? 'image/webp' : /\.jpe?g$/i.test(n) ? 'image/jpeg' : 'image/png');
export async function importSfx(files, white = settings.get('sfxWhite') !== false) {
  await loadMine(); const b = busy('효과음 팩을 넣는 중이에요.'); let n = 0, bad = 0; const made = [];
  const put = async (pk, i, v, blob) => { if (white && v === 'ink' && await opaque(blob)) blob = await whiteToAlpha(blob) || blob; await idb.put('blobs', keyOf(pk.id, i, v), blob); return blob; };
  const addWord = async (pk, t, c, vs) => { const i = pk.words.length, o = { t, c, v: {} }; for (const [v, blob] of vs) { try { const bb = await put(pk, i, v, blob), { th, wh } = await thumbOf(bb); o.v[v] = wh; if (v === 'ink' || !o.th) o.th = th; } catch (_) { bad++; } } if (Object.keys(o.v).length) { pk.words.push(o); n++; } };
  try {
    for (const f of files) {
      if (/\.zip$/i.test(f.name)) {
        const { unzipAll } = await import('../core/files.js'), ents = (await unzipAll(await f.arrayBuffer())).map(x => ({ ...x, name: x.name.normalize('NFC') })), byName = new Map(ents.map(x => [x.name, x])), blobOf = x => new Blob([x.data], { type: typeOf(x.name) });
        const idx = ents.find(x => /(^|\/)index\.json$/i.test(x.name)); let meta = null; try { meta = idx ? JSON.parse(new TextDecoder().decode(idx.data)) : null; } catch (_) { meta = null; }
        const pk = { id: uid('sp'), name: meta && meta.volume ? `효과음 Vol.${meta.volume}` : f.name.replace(/\.zip$/i, '').slice(0, 40), mine: true, at: Date.now(), words: [] }, base = idx ? idx.name.replace(/index\.json$/i, '') : '';
        for (const a of (meta && meta.assets) || []) { const vs = [['ink', 'ink'], ['white_outline', 'outline'], ['white_ink', 'white']].map(([k, v]) => [v, a[k] && byName.get((base + a[k]).normalize('NFC'))]).filter(([, x]) => x).map(([v, x]) => [v, blobOf(x)]); if (vs.length) await addWord(pk, String(a.text || ''), String(a.category || ''), vs); b.set(`효과음 팩을 넣는 중이에요. ${n}개`); }
        if (!pk.words.length) for (const x of ents) { if (!IMG.test(x.name) || /미리보기|preview|index\.json/i.test(x.name)) continue; const parts = x.name.split('/'), nm = parts.pop(); await addWord(pk, nm.replace(/\.[^.]+$/, ''), parts.pop() || '', [['ink', blobOf(x)]]); if (n % 10 === 0) b.set(`효과음 팩을 넣는 중이에요. ${n}개`); }
        if (pk.words.length) { mine.push(pk); made.push(pk); } else bad++;
      } else if (IMG.test(f.name) || /^image\//.test(f.type)) {
        // 낱장 묶음은 뺐다가 다시 만들면 새 이름표를 받아요: 예전에 놓은 효과음이 새로 넣은 다른 그림의 모양으로 바뀌지 않게
        let pk = mine.find(p => p.loose || p.id === 'sp-mine'); if (!pk) { pk = { id: uid('spl'), loose: true, name: '내가 넣은 효과음', mine: true, at: Date.now(), words: [] }; mine.push(pk); }
        await addWord(pk, f.name.replace(/\.[^.]+$/, '').slice(0, 30), '', [['ink', f]]); if (!made.includes(pk)) made.push(pk);
      } else bad++;
    }
    await saveMine(); closed.clear(); emit();
    b.done(n ? `효과음 ${n}개를 왼쪽 효과음 탭에 넣었어요 (${made.map(p => `'${p.name}'`).join(', ')}). 다른 작업에서도 바로 써요.` + (bad ? ` ${bad}개는 열 수 없었어요.` : '') : 'ZIP이나 그림에서 효과음을 찾지 못했어요. PNG·WebP가 들어 있는지 확인해 주세요.', n ? '' : 'err');
  } catch (e) { b.done('효과음 팩을 넣지 못했어요. ' + ((e && e.message) || ''), 'err'); }
  if (n) showTab();
  return n;
}
export function pickSfxFiles() { const i = h('input', { type: 'file', accept: '.zip,image/*', multiple: true }); i.onchange = () => { if (i.files.length) importSfx([...i.files]); }; i.click(); }
export const showSfxTab = () => showTab();
async function showTab() { const t = document.querySelector('.zone-tab[data-panel="sfx"]'); if (t) { if (!t.classList.contains('on')) t.click(); return; } const { togglePanel } = await import('./dock.js'); togglePanel('sfx'); }
// 내가 넣은 효과음 하나 빼기 (우클릭): 번호가 밀리지 않게 표시만 하고 그림을 지워요
async function removeWord(pk, i) {
  const w = pk.words[i]; if (!w || !await confirmBox('효과음 빼기', `'${w.t || '효과음'}'${jo(w.t || '효과음', '을/를')} 효과음 탭에서 빼요. 이미 페이지에 놓은 것은 그대로 남아요.`, '빼기', true)) return;
  for (const v of Object.keys(w.v)) await idb.del('blobs', keyOf(pk.id, i, v)); w.off = true;
  if (pk.words.every(x => x.off)) mine = mine.filter(p => p !== pk); await saveMine(); emit();
}
async function removePack(pk) {
  if (!await confirmBox('효과음 팩 빼기', `'${pk.name}' 효과음 ${pk.words.length}개를 효과음 탭에서 빼요. 이미 페이지에 놓은 효과음은 그대로 남아요.`, '빼기', true)) return;
  for (const [i, w] of pk.words.entries()) for (const v of Object.keys(w.v)) await idb.del('blobs', keyOf(pk.id, i, v));
  mine = mine.filter(p => p !== pk); await saveMine(); emit(); toast(`'${pk.name}'${jo(pk.name, '을/를')} 뺐어요.`);
}

export const sfxPanel = {
  title: '효과음',
  render(el) {
    const all0 = load(); if (!mine) loadMine().then(() => { if (mine.length) emit(); });
    const all = allPacks(), cats = [...new Set(all.flatMap(p => p.words.map(w => w.c)).filter(Boolean))], grid = h('div.sfx-grid'), want = variant();
    const paint = () => {
      const q = query.trim().toLowerCase(), out = [];
      for (const p of all) {
        const items = p.words.map((w, i) => ({ w, i })).filter(({ w }) => !w.off && (!cat || w.c === cat) && (!q || (w.t + (w.c || '')).toLowerCase().includes(q))); if (!items.length) continue;
        const shut = closed.has(p.id) && !q;
        out.push(h('div.sfx-pack', { style: 'grid-column:1/-1;display:flex;align-items:center;gap:6px;padding:6px 2px 2px;font-weight:600;cursor:pointer', role: 'button', 'aria-expanded': String(!shut), title: '눌러서 접고 펴기', onclick: () => { if (closed.has(p.id)) closed.delete(p.id); else closed.add(p.id); paint(); } },
          h('span', null, (shut ? '▸ ' : '▾ ') + p.name), h('small', { style: 'opacity:.6;font-weight:400' }, `${q ? items.length + ' / ' : ''}${p.words.filter(w => !w.off).length}개`), h('span', { style: 'flex:1' }),
          p.mine ? h('button.icon-btn', { title: '이 효과음 팩 빼기', 'aria-label': `${p.name} 빼기`, onclick: ev => { ev.stopPropagation(); removePack(p); } }, icon('close')) : null));
        if (shut) continue;
        out.push(...items.map(({ w, i }) => h('button.sfx-item', { title: `${w.t}\n눌러서 가운데에 놓거나, 끌어서 원하는 자리에 놓아요${w.v[want] ? '' : '\n이 모양이 없어서 먹선으로 비슷하게 만들어요'}${p.mine ? '\n우클릭하면 이 효과음을 빼요' : ''}`, 'aria-label': `효과음 ${w.t}`, draggable: 'true',
          onclick: () => placeSfx(p.id, i), oncontextmenu: p.mine ? ev => { ev.preventDefault(); removeWord(p, i); } : null, ondragstart: e => { e.dataTransfer.setData('application/x-potato-sfx', p.id + '|' + i); e.dataTransfer.effectAllowed = 'copy'; } }, h('img', { src: w.th, alt: '', loading: 'lazy', draggable: 'false' }), h('span', null, w.t))));
      }
      grid.replaceChildren(...out, ...(out.length ? [] : [h('p.empty', null, all.length ? '맞는 효과음이 없어요.' : '아직 효과음이 없어요. 아래 효과음 팩 넣기로 ZIP이나 그림을 넣어요.')]));
    };
    // 파일을 이 탭에 끌어다 놓아도 팩으로 넣어요
    el.ondragover = e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); };
    el.ondrop = e => { const fs = [...(e.dataTransfer.files || [])]; if (!fs.length) return; e.preventDefault(); importSfx(fs); };
    el.append(h('div.sfx-head', null,
      h('input.text', { type: 'search', placeholder: '효과음 찾기 (예: 쾅)', 'aria-label': '효과음 찾기', value: query, oninput: e => { query = e.target.value; paint(); } }),
      h('div.field-row', null,
        h('select.text', { 'aria-label': '갈래', onchange: e => { cat = e.target.value; paint(); } }, [h('option', { value: '', selected: !cat }, '모든 갈래'), ...cats.map(c => h('option', { value: c, selected: cat === c }, c))]),
        h('select.text', { 'aria-label': '모양', title: '먹선은 검은 글자, 흰 테두리는 어두운 그림 위에서도 보이게, 흰펜은 흰 글자예요', onchange: e => settings.set('sfxVar', e.target.value) }, VAR.map(([v, t]) => h('option', { value: v, selected: want === v }, t))))),
      grid, h('div', { style: 'display:grid;gap:6px;padding:0 8px 8px' },
      h('div.btn-row', null, h('button.btn.small', { title: '효과음 팩 ZIP(index.json의 세 모양도 읽어요)이나 그림 여러 장을 넣어요. 이 컴퓨터에 남아서 모든 작업에서 써요.', onclick: pickSfxFiles }, '효과음 팩 넣기…')),
      h('label.check', { title: '투명한 곳이 없는 흰 바탕 그림은 흰 곳을 지워서 넣어요' }, h('input', { type: 'checkbox', checked: settings.get('sfxWhite') !== false, onchange: e => settings.set('sfxWhite', e.target.checked) }), '흰 배경은 지우고 넣기'),
      h('p.panel-note', null, all0.length ? '눌러서 컷 페이지나 그림판에 놓은 뒤, 속성에서 모양(먹선·흰 테두리·흰펜)과 색 입히기·테두리를 바꿔요. 글자로 직접 만들려면 위쪽 줄의 효과음을 눌러요.' : '이 판에는 내장 효과음이 들어 있지 않아요. 효과음 팩을 넣어 써요.')));
    paint();
  },
};
