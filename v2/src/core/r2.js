// Cloudflare R2와 이야기하는 곳 (S3 호환 API). 화면·보관함·편집과는 따로예요: 여기서는 목록 보기, 받기, 올리기, 복사만 해요.
// - 서명(SigV4)은 브라우저에 들어 있는 암호 도구(WebCrypto)로 직접 해요. 다른 프로그램(NAIP 등)이나 바깥 묶음에 기대지 않아요.
// - 키(Access Key ID·Secret)는 넘겨받아 쓰기만 하고, 오류 글·기록에는 절대 넣지 않아요.
// - 설치판은 앱의 통신 길(T.http.fetch)로 보내서 브라우저의 주소 제한(CORS)에 걸리지 않아요. HTML판은 버킷에 CORS 설정이 있어야 해요.
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha256 = async data => hex(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data));
const hmac = async (key, msg) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(msg)));
// S3 방식 글자 바꾸기: 글자·숫자·-_.~ 만 그대로 두고 나머지는 %XX (경로의 / 는 조각마다 나눠서 지켜요)
export const uri = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
export const uriPath = key => String(key).split('/').map(uri).join('/');
const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export class R2Error extends Error {
  constructor(kind, message, extra = {}) { super(message); this.name = 'R2Error'; this.kind = kind; Object.assign(this, extra); }
}
// 사람이 읽을 오류 글 (키·서명은 넣지 않아요)
const SAY = {
  auth: '키가 맞지 않거나 이 버킷을 쓸 권한이 없어요. Access Key ID·Secret·버킷 이름을 다시 봐 주세요.',
  nobucket: '그 이름의 버킷을 찾지 못했어요. 버킷 이름과 Account ID를 다시 봐 주세요.',
  nokey: '그 파일이 R2에 없어요.',
  changed: '그사이 R2의 파일이 바뀌었어요.',
  exists: '같은 이름의 파일이 이미 있어요.',
  net: '',
  busy: 'R2가 잠깐 바빠요. 조금 뒤에 다시 해 주세요.',
  stop: '멈췄어요.',
};
const netText = app => app ? 'R2에 닿지 못했어요. 인터넷 연결과 주소(Endpoint)를 봐 주세요.' : 'R2에 닿지 못했어요. 인터넷 연결과 주소를 봐 주세요. HTML판(브라우저)에서는 버킷의 CORS 설정에서 이 주소를 허용해야 해요. 설치판은 그 설정 없이 돼요.';

// 연결 한 개. cfg = { endpoint 또는 account, bucket, publicUrl }, secret = { ak, sk }
export function r2Client(cfg, secret, opt = {}) {
  const endpoint = endpointOf(cfg), bucket = String(cfg.bucket || '').trim();
  if (!endpoint) throw new R2Error('cfg', 'Account ID나 주소(Endpoint)를 적어 주세요.');
  if (!bucket) throw new R2Error('cfg', '버킷 이름을 적어 주세요.');
  if (!secret || !secret.ak || !secret.sk) throw new R2Error('nosecret', '이 연결의 키가 없어요. 연결 설정에서 Access Key ID와 Secret을 다시 적어 주세요.');
  const base = new URL(endpoint), host = base.host, region = cfg.region || 'auto';
  const T = typeof window !== 'undefined' ? window.__TAURI__ : null, appFetch = T && T.http && T.http.fetch ? T.http.fetch : null;
  const doFetch = opt.fetch || appFetch || ((u, o) => fetch(u, o));
  let keyDay = '', keyVal = null;
  async function signKey(day) {
    if (keyDay === day && keyVal) return keyVal;
    let k = enc.encode('AWS4' + secret.sk);
    for (const part of [day, region, 's3', 'aws4_request']) k = await hmac(k, part);
    keyDay = day; keyVal = k; return k;
  }
  // 한 번 보내기. path = 버킷 뒤 경로(키), q = 주소 뒤 값들, headers = 더 보낼 머리말, body = 보낼 것(Blob)
  async function send(method, key, { q = {}, headers = {}, body = null, signal, ms = 120000 } = {}) {
    const now = new Date(), amz = now.toISOString().replace(/[-:]|\.\d{3}/g, ''), day = amz.slice(0, 8);
    const path = (base.pathname.replace(/\/$/, '')) + '/' + uri(bucket) + (key ? '/' + uriPath(key) : '');
    const query = Object.keys(q).filter(k => q[k] != null).map(k => [uri(k), uri(String(q[k]))]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([k, v]) => k + '=' + v).join('&');
    const H = { host, 'x-amz-date': amz, 'x-amz-content-sha256': body ? 'UNSIGNED-PAYLOAD' : EMPTY };
    for (const [k, v] of Object.entries(headers)) if (v != null && v !== '') H[k.toLowerCase()] = String(v).trim();
    const names = Object.keys(H).sort(), signed = names.join(';');
    const canon = [method, path, query, names.map(n => n + ':' + H[n] + '\n').join(''), signed, H['x-amz-content-sha256']].join('\n');
    const scope = `${day}/${region}/s3/aws4_request`;
    const sig = hex(await hmac(await signKey(day), ['AWS4-HMAC-SHA256', amz, scope, await sha256(canon)].join('\n')));
    const out = { ...H, authorization: `AWS4-HMAC-SHA256 Credential=${secret.ak}/${scope}, SignedHeaders=${signed}, Signature=${sig}` };
    delete out.host;   // 주소에서 저절로 들어가요 (브라우저는 직접 못 적어요)
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(new R2Error('net', 'R2가 너무 오래 대답하지 않아요.')), ms);
    const onStop = () => ac.abort(new R2Error('stop', SAY.stop));
    if (signal) { if (signal.aborted) onStop(); else signal.addEventListener('abort', onStop, { once: true }); }
    let res;
    try { res = await doFetch(base.origin + path + (query ? '?' + query : ''), { method, headers: out, body, signal: ac.signal, cache: 'no-store' }); }
    catch (e) {
      if (signal && signal.aborted) throw new R2Error('stop', SAY.stop);
      if (e instanceof R2Error) throw e;
      throw new R2Error('net', netText(!!appFetch), { retry: true });
    } finally { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onStop); }
    if (res.ok) return res;
    let code = '', text = '';
    try { text = await res.text(); code = (text.match(/<Code>([^<]+)<\/Code>/) || [])[1] || ''; } catch (_) { /* 글 없이 */ }
    const st = res.status;
    if (st === 404) throw new R2Error(code === 'NoSuchBucket' ? 'nobucket' : 'nokey', code === 'NoSuchBucket' ? SAY.nobucket : SAY.nokey, { status: st, code });
    if (st === 401 || st === 403) throw new R2Error('auth', SAY.auth, { status: st, code });
    if (st === 412 || st === 304) throw new R2Error('cond', SAY.changed, { status: st, code });
    if (st === 429 || st >= 500) throw new R2Error('busy', SAY.busy, { status: st, code, retry: true });
    throw new R2Error('http', `R2가 요청을 받아 주지 않았어요 (${st}${code ? ' ' + code : ''}).`, { status: st, code });
  }
  // 잠깐 안 되는 것(끊김·바쁨)은 몇 번 더 해 봐요
  async function again(f, signal, tries = opt.tries || 3) {
    for (let i = 0; ; i++) {
      try { return await f(); }
      catch (e) {
        if (!(e && e.retry) || i >= tries - 1 || (signal && signal.aborted)) throw e;
        await new Promise(r => setTimeout(r, (opt.wait || 500) * 3 ** i));
      }
    }
  }
  const tag = s => String(s || '').replace(/^W\//, '').replace(/^"|"$/g, '');
  const xml = async res => new DOMParser().parseFromString(await res.text(), 'application/xml');
  const txt = (n, t) => { const x = n.getElementsByTagName(t)[0]; return x ? x.textContent : ''; };
  const headOf = res => {
    const meta = {}; res.headers.forEach((v, k) => { if (k.toLowerCase().startsWith('x-amz-meta-')) meta[k.toLowerCase().slice(11)] = v; });
    return { etag: tag(res.headers.get('etag')), size: +(res.headers.get('content-length') || 0), type: res.headers.get('content-type') || '', lastModified: res.headers.get('last-modified') ? new Date(res.headers.get('last-modified')).toISOString() : '', cache: res.headers.get('cache-control') || '', meta };
  };
  const api = {
    bucket, endpoint, host,
    // 목록: 폴더 한 칸(delimiter '/')씩, 또는 deep이면 그 아래 모두. 결과 { folders: ['DH/sub/'], items: [{ key, size, etag, lastModified }], next }
    async list({ prefix = '', deep = false, token = '', max = 1000, signal } = {}) {
      const res = await again(() => send('GET', '', { q: { 'list-type': 2, prefix: prefix || null, delimiter: deep ? null : '/', 'continuation-token': token || null, 'max-keys': max }, signal }), signal);
      const d = await xml(res), root = d.documentElement;
      if (!root || root.nodeName !== 'ListBucketResult') throw new R2Error('http', 'R2가 목록 대신 알 수 없는 답을 보냈어요. 주소(Endpoint)가 맞는지 봐 주세요.');
      const items = [...root.getElementsByTagName('Contents')].map(c => ({ key: txt(c, 'Key'), size: +txt(c, 'Size') || 0, etag: tag(txt(c, 'ETag')), lastModified: txt(c, 'LastModified') })).filter(x => x.key && !x.key.endsWith('/'));
      const folders = [...root.getElementsByTagName('CommonPrefixes')].map(c => txt(c, 'Prefix')).filter(Boolean);
      return { folders, items, next: txt(root, 'IsTruncated') === 'true' ? txt(root, 'NextContinuationToken') : '' };
    },
    // 그 아래 모두 (쪽을 넘기며). onPage(지금까지 수)로 진행을 알려요
    async listAll(prefix, { signal, onPage, limit = 100000 } = {}) {
      const out = []; let token = '';
      do { const r = await api.list({ prefix, deep: true, token, signal }); out.push(...r.items); token = r.next; if (onPage) onPage(out.length); } while (token && out.length < limit);
      return out;
    },
    // 그 폴더에 뭐라도 있는지
    async any(prefix, signal) { const r = await api.list({ prefix, deep: true, max: 1, signal }); return r.items.length > 0; },
    // 파일 정보. 없으면 null
    async head(key, signal) {
      try { return headOf(await again(() => send('HEAD', key, { signal }), signal)); }
      catch (e) { if (e.kind === 'nokey') return null; throw e; }
    },
    // 받기 → { blob, etag, type, ... }
    async get(key, { signal } = {}) {
      return again(async () => {
        const res = await send('GET', key, { signal }), info = headOf(res);
        let blob;
        try { blob = await res.blob(); } catch (e) { if (signal && signal.aborted) throw new R2Error('stop', SAY.stop); throw new R2Error('net', '받는 도중에 끊겼어요.', { retry: true }); }
        if (info.size && blob.size !== info.size) throw new R2Error('net', '받는 도중에 끊겼어요.', { retry: true });
        return { ...info, size: blob.size, blob: info.type && blob.type !== info.type ? new Blob([blob], { type: info.type }) : blob };
      }, signal);
    },
    // 확장자 없는 파일이 그림인지 보기: 파일 앞부분만 조금 받아서 내용으로 알아봐요 (R2에 붙은 파일 종류도 같이). 결과 'png'·'webp'… 또는 '' (그림 아님)
    async peek(key, signal) {
      return again(async () => {
        const res = await send('GET', key, { headers: { range: 'bytes=0-31' }, signal }), type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        let b; try { b = new Uint8Array(await res.arrayBuffer()).subarray(0, 32); } catch (e) { if (signal && signal.aborted) throw new R2Error('stop', SAY.stop); throw new R2Error('net', '받는 도중에 끊겼어요.', { retry: true }); }
        return sniff(b) || TYPE_EXT[type] || '';
      }, signal);
    },
    // 파일 앞부분만 받기 (올릴 그림 준비에서 형식·크기·움직이는지 보려고). 결과 Uint8Array
    async part(key, n = 65536, signal) {
      return again(async () => {
        const res = await send('GET', key, { headers: { range: `bytes=0-${n - 1}` }, signal });
        try { return new Uint8Array(await res.arrayBuffer()).subarray(0, n); } catch (e) { if (signal && signal.aborted) throw new R2Error('stop', SAY.stop); throw new R2Error('net', '받는 도중에 끊겼어요.', { retry: true }); }
      }, signal);
    },
    // 목록에서 확장자 없는 파일마다 그림인지 알아봐서 o.pic에 적어요 ('webp' 등, 그림이 아니면 ''). 같은 파일(같은 ETag)은 한 번만 물어요
    async probe(items, { signal, conc = 6, onStep } = {}) {
      const todo = items.filter(o => o.pic === undefined && isBare(o.key) && o.size > 0); let n = 0;
      await pool(todo, conc, async o => {
        const id = bucket + '|' + o.key + '|' + (o.etag || '');
        if (PEEKED.has(id)) o.pic = PEEKED.get(id);
        else { try { o.pic = await api.peek(o.key, signal); if (PEEKED.size > 50000) PEEKED.clear(); PEEKED.set(id, o.pic); } catch (e) { if (e.kind === 'stop') return; o.pic = ''; } }
        if (onStep) onStep(++n, todo.length);
      }, signal);
      return items;
    },
    // 올리기. ifNone = 같은 이름이 없을 때만, ifMatch = 그 파일이 이 ETag 그대로일 때만. 결과 { etag }
    async put(key, blob, { type, meta = {}, cache, ifNone = false, ifMatch = '', signal } = {}) {
      const headers = { 'content-type': type || blob.type || 'application/octet-stream', 'cache-control': cache || null, 'if-none-match': ifNone ? '*' : null, 'if-match': ifMatch ? `"${ifMatch}"` : null };
      for (const [k, v] of Object.entries(meta || {})) if (/^[a-z0-9-]+$/i.test(k) && /^[\x20-\x7e]*$/.test(String(v))) headers['x-amz-meta-' + k.toLowerCase()] = v;   // 영문·숫자 값만 (한글 값은 서명이 어긋나서 빼요)
      try {
        const res = await again(() => send('PUT', key, { headers, body: blob, signal, ms: 300000 }), signal);
        return { etag: tag(res.headers.get('etag')) };
      } catch (e) { if (e.kind === 'cond') throw new R2Error(ifNone ? 'exists' : 'changed', ifNone ? SAY.exists : SAY.changed, { status: e.status }); throw e; }
    },
    // R2 안에서 복사 (받았다 다시 올리지 않아요). ifMatch = 원본이 이 ETag 그대로일 때만. 정보(종류·덧붙인 값)는 원본 그대로 따라가요
    async copy(from, to, { ifMatch = '', signal } = {}) {
      const headers = { 'x-amz-copy-source': '/' + uri(bucket) + '/' + uriPath(from), 'x-amz-copy-source-if-match': ifMatch ? `"${ifMatch}"` : null };
      let res;
      try { res = await again(() => send('PUT', to, { headers, signal }), signal); }
      catch (e) { if (e.kind === 'cond') throw new R2Error('changed', SAY.changed, { status: e.status }); throw e; }
      const t = await res.text(), code = (t.match(/<Code>([^<]+)<\/Code>/) || [])[1];   // 200으로 와도 안에 오류가 들어 있을 수 있어요
      if (code) throw new R2Error(code === 'PreconditionFailed' ? 'changed' : 'http', code === 'PreconditionFailed' ? SAY.changed : `복사하지 못했어요 (${code}).`, { code });
      return { etag: tag((t.match(/<ETag>([^<]+)<\/ETag>/) || [])[1] || '').replace(/&quot;/g, '') };
    },
    // 지우기 (백업 되돌리기·시험 뒷정리에만 써요)
    async del(key, signal) { await again(() => send('DELETE', key, { signal }), signal); },
    // 연결 시험: 목록 한 줄만 읽어 봐요 (이 버킷의 읽기·쓰기 권한만 있으면 돼요)
    async test(signal) { await api.list({ max: 1, signal }); return true; },
    // 누구나 여는 주소 (공개 주소를 적어 둔 연결만)
    publicUrl(key) { const p = String(cfg.publicUrl || '').trim().replace(/\/+$/, ''); return p ? p + '/' + uriPath(key) : ''; },
  };
  return api;
}
export function endpointOf(cfg) {
  let e = String(cfg.endpoint || '').trim();
  if (!e && cfg.account) e = `https://${String(cfg.account).trim()}.r2.cloudflarestorage.com`;
  if (!e) return '';
  if (!/^https?:\/\//i.test(e)) e = 'https://' + e;
  try { const u = new URL(e); return u.origin + u.pathname.replace(/\/+$/, ''); } catch (_) { return ''; }
}
// 파일 내용의 지문 (SHA-256). ETag는 내용 지문과 같다고 믿지 않아요
export const blobHash = async blob => sha256(await blob.arrayBuffer());
// 여러 일을 몇 개씩만 같이 (받기·올리기가 한꺼번에 몰리지 않게). f(item, i). 멈추면 남은 것은 건너뛰어요
export async function pool(items, n, f, signal) {
  let at = 0;
  const work = async () => { while (at < items.length && !(signal && signal.aborted)) { const i = at++; await f(items[i], i); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, work));
}
export const IMG_EXT = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;
export const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp' };
const TYPE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/bmp': 'bmp' };
const PEEKED = new Map();
// 이름에 확장자가 없는 파일인지 (01, DH/sub/a). 에셋 목록 파일 같은 것은 확장자가 있어서 빠져요
export const isBare = key => { const n = String(key).split('/').pop(); return !!n && !n.includes('.'); };
// 그림인지: 확장자로, 확장자가 없으면 probe가 알아본 것으로
export const isPic = o => IMG_EXT.test(o.key) || !!o.pic;
export const picExt = o => extOfKey(o.key) || o.pic || '';
// 파일 앞부분으로 그림 형식 알아보기
export function sniff(b) {
  const at = (i, ...v) => v.every((x, j) => b[i + j] === x), str = (i, s) => [...s].every((c, j) => b[i + j] === c.charCodeAt(0));
  if (b.length < 12) return '';
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'jpg';
  if (str(0, 'RIFF') && str(8, 'WEBP')) return 'webp';
  if (str(0, 'GIF8')) return 'gif';
  if (str(4, 'ftyp') && (str(8, 'avif') || str(8, 'avis'))) return 'avif';
  if (str(0, 'BM')) return 'bmp';
  return '';
}
export const extOfKey = k => ((String(k).match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();
