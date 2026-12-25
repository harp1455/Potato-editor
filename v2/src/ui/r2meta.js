// 이미 R2에 올린 폴더에서 NAI 정보(프롬프트)가 남은 그림을 찾아, 같은 주소에 지운 그림으로 바꿔 끼워요.
// 투명도에 숨은 정보는 그림을 다 받아 풀어 봐야 알 수 있어서, 폴더의 그림을 차례로 받아 봐요 (보관함에는 넣지 않아요).
import { h } from './dom.js';
import { toast, dialog, confirmBox } from './overlay.js';
import { patchMedia } from '../core/store.js';
import { settings } from '../core/settings.js';
import { byName, hasMeta, stripMeta } from '../core/files.js';
import { logErr } from '../core/errlog.js';
import { pool, isPic } from '../core/r2.js';
import { profiles, currentProfile } from '../core/r2vault.js';
import { normPrefix } from '../core/r2deploy.js';
import { getClient, r2Media } from './r2.js';

const say = e => (e && e.message) || 'R2와 이야기하지 못했어요.';

export function r2MetaDialog(init = {}) {
  if (!profiles().length) { toast('R2 연결이 없어요. 파일 → R2 ▸ \'R2 연결 설정…\'에서 먼저 만들어 주세요.', 'err'); return null; }
  let pf = init.pf || (currentProfile() || profiles()[0]).id, dir = init.dir || (settings.get('r2Last') || {})[pf] || '', client = null, rows = null, run = null;
  const body = h('div.r2-meta'), stat = h('p.dlg-text.r2-status', { role: 'status' });
  const tell = (t, kind = '') => { stat.textContent = t; stat.className = 'dlg-text r2-status' + (kind ? ' ' + kind : ''); };
  const d = dialog({ title: 'R2에서 프롬프트가 남은 그림 찾기', wide: true, outside: false, body, onClose: () => { if (run) run.abort(); }, buttons: [{ label: '닫기', primary: true }] });   // ×·Esc로도 닫혀요 (도는 중이면 멈춰요)
  d.el.classList.add('r2-dlg');
  const left = () => (rows || []).filter(r => r.state !== 'ok');
  function draw() {
    const n = left().length;
    body.replaceChildren(...[
      h('p.dlg-text', null, 'NAI는 그림 파일 속에 프롬프트를 적어 둬요. 이 폴더(하위 폴더도)의 그림을 하나씩 받아 보고, 프롬프트가 남은 그림을 알려 드려요. 찾기만 해서는 R2의 파일이 바뀌지 않아요.'),
      h('div.r2-row', null,
        h('select.text', { 'aria-label': 'R2 연결', 'data-k': 'pf', disabled: !!run, onchange: e => { pf = e.target.value; client = null; rows = null; draw(); } }, profiles().map(p => h('option', { value: p.id, selected: p.id === pf }, `${p.name} (${p.bucket})`))),
        h('input.text', { type: 'text', value: dir.replace(/\/$/, ''), placeholder: '폴더 (예: DH). 비우면 버킷 전체', 'aria-label': '폴더', 'data-k': 'dir', spellcheck: 'false', disabled: !!run, oninput: e => { dir = e.target.value; } }),
        run ? h('button.btn', { 'data-act': 'stop', onclick: () => run && run.abort() }, '멈추기') : h('button.btn.primary', { 'data-act': 'scan', onclick: scan }, '찾기')),
      rows && rows.length ? h('div.r2-rows', { role: 'list' }, rows.slice(0, 400).map(r => h('div.r2-rowi', { role: 'listitem', 'data-key': r.key, 'data-state': r.state }, h('span.r2-rk', { title: r.key }, r.key), h('span.r2-rt' + (r.state === 'ok' ? '.ok' : '.err'), null, r.state === 'ok' ? '지움' : r.state === 'fail' ? '실패' : '프롬프트 남음'), h('span.r2-rw', null, r.why || ''), h('span'))), rows.length > 400 ? h('p.dlg-text', null, `… 그 밖에 ${rows.length - 400}개`) : null) : null,
      rows && n ? h('div.r2-row', null, h('span.grow'), h('button.btn.primary', { 'data-act': 'clean', disabled: !!run, onclick: clean }, `${n}장에서 프롬프트 지우기…`)) : null,
      stat].filter(Boolean));
  }
  // 일하는 동안 '찾기' 자리에 멈추기 단추를 둬요
  async function work(f) {
    run = new AbortController(); draw();
    try { client = client || await getClient(pf); if (client) await f(run.signal); }
    catch (e) { if (e.kind === 'stop') tell('멈췄어요.'); else tell(say(e), 'err'); }
    run = null; draw();
  }
  const scan = () => work(async signal => {
    rows = []; const at = normPrefix(dir); tell('폴더의 그림을 세는 중이에요.');
    const pics = (await client.probe(await client.listAll(at, { signal, onPage: n => tell(`폴더의 그림을 세는 중이에요. ${n}개`) }), { signal })).filter(o => isPic(o) && !/\.gif$/i.test(o.key)); let n = 0, bad = 0;
    await pool(pics, 4, async o => {
      try { const r = await client.get(o.key, { signal }); if (await hasMeta(r.blob)) rows.push({ key: o.key, etag: r.etag || o.etag, state: 'wait', why: '' }); }
      catch (e) { if (e.kind === 'stop') return; bad++; logErr('R2 프롬프트 찾기', `${o.key}: ${say(e)}`); }
      tell(`그림을 살펴보는 중이에요. ${++n} / ${pics.length}`);
    }, signal);
    rows.sort((a, b) => byName(a.key, b.key));
    const miss = bad ? ` 받지 못한 그림 ${bad}장은 오류 기록에 남겼어요.` : '', stop = signal.aborted ? ` 도중에 멈춰서 ${n}장까지만 봤어요.` : '';
    tell(!pics.length ? '이 폴더에 그림이 없어요.' : rows.length ? `그림 ${n}장 가운데 ${rows.length}장에 프롬프트가 남아 있어요.${miss}${stop}` : `살펴본 그림 ${n}장에 남은 프롬프트가 없어요.${miss}${stop}`, rows.length || bad ? 'err' : 'ok');
  });
  async function clean() {
    const todo = left(); if (!todo.length || !await confirmBox('프롬프트 지우기', `R2의 그림 ${todo.length}장을 프롬프트만 지운 그림으로 바꿔요. 주소와 그림 모양은 그대로예요. 지운 프롬프트는 R2에서 되돌릴 수 없으니, 원본 파일을 PC에 갖고 있는지 먼저 확인해 주세요.`, `${todo.length}장 지우기`, true)) return;
    await work(async signal => {
      let n = 0; const mine = new Map(r2Media().filter(m => m.r2.pf === pf && m.r2.b === client.bucket).map(m => [m.r2.k, m])), patch = new Map();
      await pool(todo, 3, async r => {
        try {
          const o = await client.get(r.key, { signal }), info = await client.head(r.key, signal), b = await stripMeta(o.blob);
          if (await hasMeta(b)) throw new Error('이 그림의 정보는 지우지 못했어요');
          const x = await client.put(r.key, b, { type: (info && info.type) || o.blob.type, meta: info ? info.meta : {}, cache: (info && info.cache) || '', ifMatch: o.etag || r.etag, signal });
          r.state = 'ok'; r.why = ''; const m = mine.get(r.key); if (m && m.r2.et === (o.etag || r.etag)) patch.set(m.id, { r2: { ...m.r2, over: { et: x.etag || '', at: Date.now() } } });   // 내가 바꾼 것이라 'R2에서 바뀜'으로 보이지 않게
        } catch (e) { if (e.kind === 'stop') return; r.state = 'fail'; r.why = e.kind === 'changed' ? '그사이 R2의 파일이 바뀌었어요. 다시 찾아 주세요' : say(e); logErr('R2 프롬프트 지우기', `${r.key}: ${r.why}`); }
        tell(`프롬프트를 지우는 중이에요. ${++n} / ${todo.length}`);
      }, signal);
      if (patch.size) patchMedia(patch);
      const ok = todo.filter(r => r.state === 'ok').length, bad = todo.filter(r => r.state === 'fail').length;
      tell(`${ok}장에서 프롬프트를 지웠어요.${bad ? ` ${bad}장은 지우지 못했어요.` : ''}${signal.aborted ? ' 도중에 멈췄어요.' : ''} 공개 주소에는 옛 그림이 잠시 더 보일 수 있어요. 급하면 Cloudflare에서 캐시를 지워 주세요.`, bad ? 'err' : 'ok');
    });
  }
  draw(); const first = body.querySelector('[data-k=dir]'); if (first) first.focus();   // 처음에는 폴더 칸에
  return d;
}
