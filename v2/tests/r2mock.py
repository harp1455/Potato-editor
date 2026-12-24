"""시험용 가짜 R2 (S3 호환). 진짜 R2처럼 서명(SigV4)을 직접 다시 계산해서 맞을 때만 받아 줘요.
목록(ListObjectsV2: prefix·delimiter·max-keys·continuation-token), 받기, 정보, 올리기(If-None-Match·If-Match), 복사(x-amz-copy-source·if-match), 지우기.
log = 받은 요청 기록 [(method, key, 무엇)], fail = {key: 남은 실패 횟수} (503을 돌려줘요)."""
import hashlib, hmac, threading, time, re
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit
from xml.sax.saxutils import escape

AK, SK, BUCKET = 'TESTACCESSKEYID0000000000000000ab', 'test-secret-DO-NOT-LEAK-9f8e7d6c5b4a39281706f5e4d3c2b1a0', 'assets'


class Mock:
    def __init__(self):
        self.objs, self.log, self.fail, self.lock, self.slow, self.stale, self.private = {}, [], {}, threading.Lock(), 0, {}, '\0'
        mock = self

        class H(BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def log_message(self, *a): pass

            def _send(self, code, body=b'', headers=None):
                self.send_response(code)
                for k, v in {'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag, Content-Length, Content-Type, Last-Modified, Cache-Control, x-amz-meta-code, x-amz-meta-tags, x-amz-meta-pote-src, x-amz-meta-pote-prep', 'Content-Length': str(len(body)), **(headers or {})}.items():
                    self.send_header(k, v)
                self.end_headers()
                if self.command != 'HEAD': self.wfile.write(body)

            def _err(self, code, name): self._send(code, f'<?xml version="1.0"?><Error><Code>{name}</Code><Message>{name}</Message></Error>'.encode(), {'Content-Type': 'application/xml'})

            def do_OPTIONS(self):
                self._send(204, b'', {'Access-Control-Allow-Methods': 'GET, PUT, HEAD, DELETE', 'Access-Control-Allow-Headers': self.headers.get('Access-Control-Request-Headers', '*'), 'Access-Control-Max-Age': '600'})

            def _signed(self, body):
                a = self.headers.get('Authorization', ''); m = re.match(r'AWS4-HMAC-SHA256 Credential=([^/]+)/(\d{8})/([^/]+)/s3/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$', a)
                if not m or m.group(1) != AK: return False
                _, day, region, signed, sig = m.groups(); u = urlsplit(self.path)
                amz = self.headers.get('x-amz-date', '')
                if not amz.startswith(day) or 'host' not in signed.split(';') or 'x-amz-date' not in signed.split(';') or 'x-amz-content-sha256' not in signed.split(';'): return False
                ph = self.headers.get('x-amz-content-sha256', '')
                if ph != 'UNSIGNED-PAYLOAD' and ph != hashlib.sha256(body).hexdigest(): return False
                for h in self.headers.keys():   # x-amz-* 머리말은 모두 서명에 들어 있어야 해요
                    if h.lower().startswith('x-amz-') and h.lower() not in signed.split(';'): return False
                q = '&'.join(sorted(u.query.split('&'))) if u.query else ''
                canon = '\n'.join([self.command, u.path, q, ''.join(f'{h}:{" ".join(self.headers.get(h, "").split())}\n' for h in signed.split(';')), signed, ph])
                k = ('AWS4' + SK).encode()
                for part in (day, region, 's3', 'aws4_request'): k = hmac.new(k, part.encode(), hashlib.sha256).digest()
                want = hmac.new(k, '\n'.join(['AWS4-HMAC-SHA256', amz, f'{day}/{region}/s3/aws4_request', hashlib.sha256(canon.encode()).hexdigest()]).encode(), hashlib.sha256).hexdigest()
                return hmac.compare_digest(want, sig)

            def _go(self):
                n = int(self.headers.get('Content-Length') or 0); body = self.rfile.read(n) if n else b''
                u = urlsplit(self.path); parts = u.path.lstrip('/').split('/', 1); bucket = unquote(parts[0]); key = unquote(parts[1]) if len(parts) > 1 else ''
                q = dict((unquote(a), unquote(b)) for a, _, b in (x.partition('=') for x in u.query.split('&') if x))
                if self.command == 'GET' and u.path.startswith('/pub/'):   # 누구나 여는 공개 주소 (서명 없이). stale = 옛 그림을 돌려주는 중간 저장 흉내
                    k = unquote(u.path[5:]); o = mock.stale.get(k) or mock.objs.get(k); mock.log.append(('PUB', k, ''))
                    return self._send(200, o['body'], {'Content-Type': o['type']}) if o and not k.startswith(mock.private) else self._err(404, 'NoSuchKey')
                if not self._signed(body): mock.log.append((self.command, key, 'badsig')); return self._err(403, 'SignatureDoesNotMatch')
                if bucket != BUCKET: return self._err(404, 'NoSuchBucket')
                if mock.slow: time.sleep(mock.slow)
                with mock.lock:
                    if mock.fail.get(key, 0) > 0 and self.command in ('PUT', 'GET'):
                        mock.fail[key] -= 1; mock.log.append((self.command, key, '503')); return self._err(503, 'ServiceUnavailable')
                    if self.command == 'GET' and not key: return self._list(q)
                    o = mock.objs.get(key)
                    if self.command in ('GET', 'HEAD'):
                        mock.log.append((self.command, key, ''))
                        if not o: return self._err(404, 'NoSuchKey')
                        rg = re.match(r'bytes=(\d+)-(\d*)$', self.headers.get('Range') or ''); body = o['body']
                        if rg and self.command == 'GET': a, b = int(rg[1]), int(rg[2] or len(body) - 1); mock.log[-1] = ('PEEK', key, ''); return self._send(206, body[a:b + 1], {'ETag': f'"{o["etag"]}"', 'Content-Type': o['type'], 'Content-Range': f'bytes {a}-{min(b, len(body) - 1)}/{len(body)}'})
                        return self._send(200, o['body'], {'ETag': f'"{o["etag"]}"', 'Content-Type': o['type'], 'Last-Modified': o['lm'].strftime('%a, %d %b %Y %H:%M:%S GMT'), **({'Cache-Control': o['cache']} if o.get('cache') else {}), **{'x-amz-meta-' + k: v for k, v in o['meta'].items()}})
                    if self.command == 'DELETE':
                        mock.log.append(('DELETE', key, '')); mock.objs.pop(key, None); return self._send(204)
                    if self.command == 'PUT':
                        src = self.headers.get('x-amz-copy-source')
                        if src:
                            sb, _, sk = unquote(src).lstrip('/').partition('/'); so = mock.objs.get(sk)
                            mock.log.append(('COPY', key, sk))
                            if sb != BUCKET or not so: return self._err(404, 'NoSuchKey')
                            im = self.headers.get('x-amz-copy-source-if-match')
                            if im and im.strip('"') != so['etag']: return self._err(412, 'PreconditionFailed')
                            mock.objs[key] = {**so, 'lm': datetime.now(timezone.utc)}
                            return self._send(200, f'<?xml version="1.0"?><CopyObjectResult><ETag>&quot;{so["etag"]}&quot;</ETag></CopyObjectResult>'.encode(), {'Content-Type': 'application/xml'})
                        mock.log.append(('PUT', key, ''))
                        if self.headers.get('If-None-Match') == '*' and o: return self._err(412, 'PreconditionFailed')
                        im = self.headers.get('If-Match')
                        if im and (not o or im.strip('"') != o['etag']): return self._err(412, 'PreconditionFailed')
                        mock.put(key, body, self.headers.get('Content-Type', ''), {h[11:].lower(): v for h, v in self.headers.items() if h.lower().startswith('x-amz-meta-')}, self.headers.get('Cache-Control', ''))
                        return self._send(200, b'', {'ETag': f'"{mock.objs[key]["etag"]}"'})
                self._err(405, 'MethodNotAllowed')

            def _list(self, q):
                prefix, delim, maxk, token = q.get('prefix', ''), q.get('delimiter', ''), min(1000, int(q.get('max-keys', 1000))), q.get('continuation-token', '')
                mock.log.append(('LIST', prefix, delim))
                keys = sorted(k for k in mock.objs if k.startswith(prefix)); rows, seen = [], set()
                for k in keys:   # 폴더(공통 앞머리)도 한 줄로 세요
                    rest = k[len(prefix):]
                    if delim and delim in rest:
                        cp = prefix + rest.split(delim)[0] + delim
                        if cp not in seen: seen.add(cp); rows.append(('p', cp))
                    else: rows.append(('k', k))
                at = int(token[1:]) if token else 0; page = rows[at:at + maxk]; more = at + maxk < len(rows)
                x = ['<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">', f'<Name>{BUCKET}</Name><Prefix>{escape(prefix)}</Prefix><KeyCount>{len(page)}</KeyCount><MaxKeys>{maxk}</MaxKeys><IsTruncated>{"true" if more else "false"}</IsTruncated>']
                if more: x.append(f'<NextContinuationToken>t{at + maxk}</NextContinuationToken>')
                for kind, k in page:
                    if kind == 'p': x.append(f'<CommonPrefixes><Prefix>{escape(k)}</Prefix></CommonPrefixes>')
                    else: o = mock.objs[k]; x.append(f'<Contents><Key>{escape(k)}</Key><LastModified>{o["lm"].strftime("%Y-%m-%dT%H:%M:%S.000Z")}</LastModified><ETag>&quot;{o["etag"]}&quot;</ETag><Size>{len(o["body"])}</Size><StorageClass>STANDARD</StorageClass></Contents>')
                x.append('</ListBucketResult>')
                self._send(200, ''.join(x).encode(), {'Content-Type': 'application/xml'})

            do_GET = do_HEAD = do_PUT = do_DELETE = _go

        self.srv = ThreadingHTTPServer(('127.0.0.1', 0), H); self.srv.daemon_threads = True
        self.url = f'http://127.0.0.1:{self.srv.server_address[1]}'
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def put(self, key, body, ctype='application/octet-stream', meta=None, cache=''):
        self.objs[key] = {'body': body, 'etag': hashlib.md5(body).hexdigest(), 'type': ctype, 'meta': meta or {}, 'cache': cache, 'lm': datetime.now(timezone.utc)}

    def keys(self, prefix=''): return sorted(k for k in self.objs if k.startswith(prefix))

    def writes(self, prefix): return [x for x in self.log if x[0] in ('PUT', 'COPY', 'DELETE') and x[1].startswith(prefix)]

    def close(self): self.srv.shutdown()
