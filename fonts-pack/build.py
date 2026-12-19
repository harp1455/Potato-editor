#!/usr/bin/env python3
"""포테 폰트 모음 만들기.

fonts.json 의 글꼴을 원래 배포처에서 받아 글꼴마다 zip 하나, 묶음마다 zip 하나로 묶고
미리보기 보드(board.html)와 목록(index.json, LICENSES.md)을 만들어요.
결과물은 out/ 에 생기고, 깃허브 릴리스(fonts-N)에 올리는 일은 워크플로가 해요.

  python3 fonts-pack/build.py              # 전부
  python3 fonts-pack/build.py hahmlet orbit  # 몇 개만 (시험용)

필요: fonttools, brotli (pip install fonttools brotli)
"""
import base64, io, json, os, re, sys, tarfile, time, urllib.request, zipfile, datetime, html
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

HERE = Path(__file__).resolve().parent
OUT = Path(os.environ.get('FONTS_OUT', HERE.parent / 'out' / 'fonts'))
CAT = json.loads((HERE / 'fonts.json').read_text('utf-8'))
TOKEN = os.environ.get('GITHUB_TOKEN') or os.environ.get('GH_TOKEN')
FONT_EXT = ('.otf', '.ttf')
WNAME = {100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black', 950: 'ExtraBlack'}
WKO = {100: '아주 가늘게', 200: '더 가늘게', 300: '가늘게', 400: '보통', 500: '중간', 600: '조금 굵게', 700: '굵게', 800: '더 굵게', 900: '아주 굵게', 950: '가장 굵게'}

SAMPLE = {
    'kr': '밤하늘 아래 너의 노래가 들려 1234',
    'jp': '夜明けの歌 まあ、きみの声 2026',
    'latin': 'Midnight Music Video 2026',
}
GLYPHS_EXTRA = '가나다라마바사아자차카타파하 ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!?.,·—「」'


def log(*a):
    print(*a, flush=True)


def get(url, api=False, tries=4):
    hdr = {'User-Agent': 'pote-fonts-pack'}
    if api:
        hdr['Accept'] = 'application/vnd.github+json'
    if TOKEN and ('api.github.com' in url):
        hdr['Authorization'] = 'Bearer ' + TOKEN
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=hdr), timeout=180) as r:
                return r.read()
        except Exception as e:  # 잠깐 끊기면 다시
            if i == tries - 1:
                raise RuntimeError(f'{url}: {e}')
            time.sleep(3 * (i + 1))


def members(blob, name):
    """zip·tgz 안의 파일들을 (경로, 바이트)로. 그냥 파일이면 그 하나."""
    if blob[:2] == b'PK':
        z = zipfile.ZipFile(io.BytesIO(blob))
        for n in z.namelist():
            if not n.endswith('/'):
                yield n, z.read(n)
    elif blob[:2] == b'\x1f\x8b':
        t = tarfile.open(fileobj=io.BytesIO(blob), mode='r:gz')
        for m in t.getmembers():
            if m.isfile():
                yield m.name, t.extractfile(m).read()
    else:
        yield name, blob


def pick(items, src):
    fre = re.compile(src['fonts']) if src.get('fonts') else None
    lre = re.compile(src['lic']) if src.get('lic') else None
    skip = re.compile(src['skip']) if src.get('skip') else None
    fonts, lics = [], []
    for path, data in items:
        if skip and skip.search(path):
            continue
        if fre and fre.search(path) and path.lower().endswith(FONT_EXT):
            fonts.append((path, data))
        elif lre and lre.search(path):
            lics.append((path, data))
    return fonts, lics


def tree(repo, ref):
    if not ref:
        ref = json.loads(get(f'https://api.github.com/repos/{repo}', api=True))['default_branch']
    t = json.loads(get(f'https://api.github.com/repos/{repo}/git/trees/{ref}?recursive=1', api=True))
    return ref, [x['path'] for x in t['tree'] if x['type'] == 'blob']


def fetch(src, meta):
    """출처 하나에서 (글꼴들, 라이선스들)을 받아요."""
    if 'url' in src:
        blob = get(src['url'])
        name = src['url'].rsplit('/', 1)[-1]
        if 'fonts' not in src and src.get('lic'):
            return [], [(urllib.request.unquote(name), blob)]
        return pick(members(blob, name), src)
    if 'raw' in src:
        fonts, lics = [], []
        for p in src['files']:
            b = get(f"https://raw.githubusercontent.com/{src['raw']}/{src['ref']}/{p}")
            (fonts if p.lower().endswith(FONT_EXT) else lics).append((p, b))
        return fonts, lics
    if 'gfonts' in src:
        base = f"https://raw.githubusercontent.com/google/fonts/main/ofl/{src['gfonts']}/"
        md = get(base + 'METADATA.pb').decode('utf-8')
        files = re.findall(r'filename: "([^"]+)"', md)
        d = re.search(r'designer: "([^"]+)"', md)
        if d:
            meta['maker'] = d.group(1)
        fonts = [(f, get(base + urllib.request.quote(f))) for f in files]
        return fonts, [('OFL.txt', get(base + 'OFL.txt'))]
    if 'npm' in src:
        info = json.loads(get(f"https://registry.npmjs.org/{src['npm']}/latest"))
        meta['version'] = info.get('version')
        return pick(members(get(info['dist']['tarball']), 'pkg.tgz'), src)
    if 'tree' in src:
        ref, paths = tree(src['tree'], src.get('ref'))
        want = []
        fre = re.compile(src['fonts']) if src.get('fonts') else None
        lre = re.compile(src['lic']) if src.get('lic') else None
        skip = re.compile(src['skip']) if src.get('skip') else None
        for p in paths:
            if skip and skip.search(p):
                continue
            if (fre and fre.search(p) and p.lower().endswith(FONT_EXT)) or (lre and lre.search(p)):
                want.append(p)
        if fre and not any(p.lower().endswith(FONT_EXT) for p in want):
            log('  ! 맞는 글꼴이 없어요. 저장소 글꼴 파일:', [p for p in paths if p.lower().endswith(FONT_EXT)][:60])
        items = [(p, get(f"https://raw.githubusercontent.com/{src['tree']}/{ref}/{urllib.request.quote(p)}")) for p in want]
        return pick(items, src)
    if 'release' in src:
        rel = json.loads(get(f"https://api.github.com/repos/{src['release']}/releases/latest", api=True))
        meta['version'] = rel.get('tag_name')
        are = re.compile(src['asset'])
        fonts, lics = [], []
        for a in rel['assets']:
            if are.search(a['name']):
                blob = get(a['browser_download_url'])
                s2 = dict(src)
                s2.setdefault('fonts', r'\.(otf|ttf)$')
                f, l = pick(members(blob, a['name']), s2)
                fonts += f
                lics += l
        if not fonts:
            log('  ! 릴리스 첨부 파일:', [a['name'] for a in rel['assets']])
        return fonts, lics
    raise ValueError(src)


def nm(font, i):
    r = font['name'].getName(i, 3, 1, 0x409) or font['name'].getName(i, 1, 0, 0)
    return str(r) if r else ''


def info(data):
    f = TTFont(io.BytesIO(data), lazy=True)
    cmap = f.getBestCmap() or {}
    hangul = sum(1 for c in cmap if 0xAC00 <= c <= 0xD7A3)
    kana = sum(1 for c in cmap if 0x3040 <= c <= 0x30FF)
    kanji = sum(1 for c in cmap if 0x4E00 <= c <= 0x9FFF)
    axes = [(a.axisTag, a.minValue, a.defaultValue, a.maxValue) for a in f['fvar'].axes] if 'fvar' in f else []
    return {
        'family': nm(f, 16) or nm(f, 1), 'style': nm(f, 17) or nm(f, 2), 'full': nm(f, 4),
        'weight': f['OS/2'].usWeightClass if 'OS/2' in f else 400,
        'italic': bool(f['OS/2'].fsSelection & 1) if 'OS/2' in f else False,
        'glyphs': len(cmap), 'hangul': hangul, 'kana': kana, 'kanji': kanji, 'axes': axes,
        'copyright': nm(f, 0),
    }


def rename(font, family, style, weight, italic):
    """정적 굵기 하나로 뽑은 글꼴의 이름표를 고쳐요 (프로그램에서 굵기별로 따로 보이게)."""
    name = font['name']
    ribbi = style in ('Regular', 'Bold', 'Italic', 'Bold Italic')
    fam1 = family if ribbi else f'{family} {style.replace(" Italic", "")}'
    sub1 = style if ribbi else ('Italic' if italic else 'Regular')
    ps = (family + '-' + style).replace(' ', '')
    for rec in list(name.names):
        if rec.nameID in (1, 2, 3, 4, 6, 16, 17, 21, 22, 25):
            name.removeNames(nameID=rec.nameID)
    for nid, val in ((1, fam1), (2, sub1), (3, f'{ps};pote-fonts'), (4, f'{family} {style}'), (6, ps), (16, family), (17, style)):
        name.setName(val, nid, 3, 1, 0x409)
        name.setName(val, nid, 1, 0, 0)
    os2 = font['OS/2']
    os2.usWeightClass = weight
    sel = os2.fsSelection & ~0b1100001  # italic, bold, regular 비트 다시
    if italic:
        sel |= 1
    if weight >= 700 and style.startswith('Bold'):
        sel |= 0b100000
    if not italic and not (weight >= 700 and style.startswith('Bold')):
        sel |= 0b1000000
    os2.fsSelection = sel
    font['head'].macStyle = (1 if (weight >= 700 and style.startswith('Bold')) else 0) | (2 if italic else 0)
    if 'STAT' in font:
        del font['STAT']


def statics(fname, data, weights):
    """가변 글꼴(wght)에서 굵기마다 정적 글꼴을 뽑아요. 다른 축은 기본값으로 둬요."""
    src = TTFont(io.BytesIO(data))
    axes = {a.axisTag: a for a in src['fvar'].axes}
    if 'wght' not in axes:
        return []
    fam = nm(src, 16) or nm(src, 1)
    italic = 'italic' in fname.lower()
    out = []
    for w in weights:
        a = axes['wght']
        if not (a.minValue <= w <= a.maxValue):
            continue
        loc = {t: (w if t == 'wght' else ax.defaultValue) for t, ax in axes.items()}
        f = instancer.instantiateVariableFont(TTFont(io.BytesIO(data)), loc, inplace=False)
        style = WNAME[w] + (' Italic' if italic else '')
        if style == 'Regular Italic':
            style = 'Italic'
        rename(f, fam, style, w, italic)
        buf = io.BytesIO()
        f.save(buf)
        out.append((f"{fam.replace(' ', '')}-{style.replace(' ', '')}.ttf", buf.getvalue()))
    return out


def woff2_subset(data, text):
    opt = subset.Options()
    opt.flavor = 'woff2'
    opt.layout_features = ['*']
    opt.name_IDs = []
    opt.notdef_outline = True
    f = TTFont(io.BytesIO(data))
    s = subset.Subsetter(opt)
    s.populate(text=text)
    s.subset(f)
    buf = io.BytesIO()
    f.flavor = 'woff2'
    f.save(buf)
    return buf.getvalue()


OFL_NOTE = '이 글꼴은 SIL 오픈 폰트 라이선스 1.1(OFL)을 따라요. 원문: https://openfontlicense.org/open-font-license-official-text/\n'


def readme(m, files):
    lines = [
        f"{m['name']} ({m['en']})",
        f"만든 곳: {m['maker']}",
        f"라이선스: {m['license_name']}",
        f"원래 배포처: {m['home']}",
        f"받은 날: {m['fetched']}" + (f" (판 {m['version']})" if m.get('version') else ''),
        '',
        '들어 있는 굵기:',
        *[f"  - {f['file']}  ({f['weight_ko']}, {f['weight']})" for f in files if not f['variable']],
        *([f"  - {f['file']}  (가변 글꼴: 굵기를 자유롭게 바꾸는 한 파일)" for f in files if f['variable']]),
        '',
        '쓰는 법',
        '  - 컴퓨터에 깔기: 글꼴 파일을 두 번 눌러 [설치]를 누르면 포테 스튜디오의 "내 컴퓨터 글꼴"에도 나와요.',
        '  - 이 작업에만 넣기: 포테 스튜디오 글꼴 고르는 칸에서 "글꼴 파일 넣기…"로 파일을 고르세요.',
        '',
        '지킬 것',
        '  - 영상·만화·썸네일·인쇄물 등 결과물은 상업적으로 써도 돼요.',
        '  - 글꼴 파일 자체를 돈 받고 파는 것은 안 돼요. 파일을 남에게 줄 때는 이 폴더의 라이선스 파일을 함께 주세요.',
        '  - 이 안내는 법률 자문이 아니에요. 자세한 조건은 라이선스 원문을 따르세요.',
    ]
    return '\n'.join(lines) + '\n'


def build_one(m, day):
    log(f"■ {m['id']} ({m['name']})")
    fonts, lics = [], []
    for src in m['src']:
        f, l = fetch(src, m)
        fonts += f
        lics += l
    seen, uniq = set(), []
    fonts.sort(key=lambda x: not x[0].lower().endswith('.otf'))  # 같은 이름이면 OTF 하나만
    for p, b in fonts:
        base = p.rsplit('/', 1)[-1]
        stem = base.rsplit('.', 1)[0].lower()
        if stem not in seen:
            seen.add(stem)
            uniq.append((base, b))
    if not uniq:
        raise RuntimeError(f"{m['id']}: 글꼴 파일을 못 찾았어요")
    files, payload = [], []
    for base, b in uniq:
        i = info(b)
        var = bool(i['axes'])
        files.append({'file': ('가변(variable)/' if var and m.get('static') else '') + base, 'variable': var, **i})
        payload.append((files[-1]['file'], b))
        if var and m.get('static'):
            for sb, sd in statics(base, b, m['static']):
                si = info(sd)
                files.append({'file': sb, 'variable': False, **si})
                payload.append((sb, sd))
    for f in files:
        f['weight_ko'] = WKO[min(WKO, key=lambda k: abs(k - f['weight']))] + (' 기울임' if f['italic'] else '')
    m['fetched'] = day
    m['license_name'] = {'OFL-1.1': 'SIL 오픈 폰트 라이선스 1.1 (OFL)', 'Gyun-1.0': '균 글꼴 라이선스 1.0 (판매 말고는 모두 자유, 재배포 가능)'}[m['license']]
    if not m.get('maker') or m['maker'] == '':
        m['maker'] = files[0]['copyright'][:60]
    # 라이선스: 원문 파일이 있으면 그것, 없으면 OFL 원문 + 글꼴 속 저작권 문구
    lic_files = []
    for p, b in lics:
        base = p.rsplit('/', 1)[-1]
        if base not in [x[0] for x in lic_files]:
            lic_files.append((base, b))
    if not lic_files:
        if m['license'] != 'OFL-1.1':
            raise RuntimeError(f"{m['id']}: 라이선스 원문을 못 받았어요")
        cr = sorted({f['copyright'] for f in files if f['copyright']})
        lic_files.append(('OFL.txt', ('\n'.join(cr) + '\n\n' + (HERE / 'OFL-1.1.txt').read_text('utf-8')).encode('utf-8')))
        m['license_note'] = '배포처 묶음에 라이선스 파일이 없어서 글꼴 속 저작권 문구와 OFL 원문을 함께 넣었어요.'
    m['files'] = [{k: f[k] for k in ('file', 'family', 'style', 'weight', 'weight_ko', 'italic', 'variable', 'axes', 'glyphs', 'hangul', 'kana', 'kanji')} for f in files]
    statics_only = [f for f in files if not f['variable']]
    m['weights'] = sorted({f['weight'] for f in statics_only}) or sorted({f['weight'] for f in files})
    m['nweights'] = len([f for f in statics_only if not f['italic']]) or 1
    m['hangul'] = max(f['hangul'] for f in files)
    m['kana'] = max(f['kana'] for f in files)
    m['kanji'] = max(f['kanji'] for f in files)
    cov = []
    if m['hangul']:
        cov.append('한글 11,172자 전부' if m['hangul'] >= 11172 else f"한글 {m['hangul']:,}자(자주 쓰는 글자만, 드문 글자는 다른 글꼴로 보여요)")
    if m['group'] == 'jp' or (m['kana'] > 150 and m['kanji'] > 1000):
        cov.append(f"가나·한자 {m['kana'] + m['kanji']:,}자")
    if not cov:
        cov.append('영문·숫자 전용')
    m['cover'] = ' · '.join(cov)
    folder = m['name']
    zbuf = io.BytesIO()
    with zipfile.ZipFile(zbuf, 'w', zipfile.ZIP_DEFLATED) as z:
        for fn, b in payload:
            z.writestr(f'{folder}/{fn}', b)
        for fn, b in lic_files:
            z.writestr(f'{folder}/{fn}', b)
        z.writestr(f'{folder}/읽어 주세요.txt', readme(m, m['files']))
    m['asset'] = f"{m['group']}-{m['id']}.zip"
    m['size'] = len(zbuf.getvalue())
    (OUT / m['asset']).write_bytes(zbuf.getvalue())
    # 미리보기용 작은 글꼴 (보드에 들어가는 글자만)
    lang = 'jp' if m['group'] == 'jp' else ('latin' if m['group'] == 'latin' else 'kr')
    text = SAMPLE[lang] + GLYPHS_EXTRA + m['name'] + m['en']
    if lang == 'kr':
        text += SAMPLE['latin']
    prev = statics_only or files
    by_w = {}
    for f, (fn, b) in zip(files, payload):
        if f in prev and not f['italic']:
            by_w.setdefault(f['weight'], b)
    if not by_w:
        by_w[files[0]['weight']] = payload[0][1]
    if len(by_w) > 5:
        ws = sorted(by_w)
        keep = {ws[0], ws[-1], min(ws, key=lambda w: abs(w - 400)), min(ws, key=lambda w: abs(w - 700)), min(ws, key=lambda w: abs(w - 550))}
        by_w = {w: by_w[w] for w in keep}
    m['preview'] = {str(w): base64.b64encode(woff2_subset(b, text)).decode() for w, b in sorted(by_w.items())}
    m['lang'] = lang
    log(f"  {len(files)}개 파일, 굵기 {m['weights']}, 한글 {m['hangul']}자, {m['size'] / 1e6:.1f}MB")
    return m


def board(fonts, tag, repo):
    groups = CAT['groups']
    faces, cards = [], []
    for m in fonts:
        for w, b64 in m['preview'].items():
            faces.append(f"@font-face{{font-family:'pv-{m['id']}';font-weight:{w};src:url(data:font/woff2;base64,{b64}) format('woff2')}}")
    dl = f'https://github.com/{repo}/releases/download/{tag}/'
    for g in groups:
        items = [m for m in fonts if m['group'] == g['id']]
        if not items:
            continue
        cs = []
        for m in items:
            ws = sorted(int(w) for w in m['preview'])
            main = 700 if 700 in ws else ws[len(ws) // 2]
            ladder = ''.join(f"<span style=\"font-weight:{w}\" title=\"{WKO[min(WKO, key=lambda k: abs(k - w))]} {w}\">{'가' if m['lang'] == 'kr' else ('あ' if m['lang'] == 'jp' else 'Ag')}</span>" for w in ws)
            badges = ''.join(f'<b class="ok">{x}</b>' for x in ('인쇄', '영상', '웹', '썸네일', '로고')) + '<b class="no">파일 판매 X</b>'
            cs.append(f"""<article class="card" data-lang="{m['lang']}" style="--f:'pv-{m['id']}'">
<div class="top"><h3>{html.escape(m['name'])}<small>{html.escape(m['en'])}</small></h3><span class="tag">{m['nweights']}굵기</span></div>
<p class="big" style="font-weight:{main}">{html.escape(SAMPLE[m['lang']])}</p>
<p class="ladder">{ladder}</p>
<p class="why">{html.escape(m['why'])}</p>
<p class="badges">{badges}</p>
<p class="meta">{html.escape(m['maker'])} · {html.escape(m['license_name'].split(' (')[0])} · {m['cover']}</p>
<p class="links"><a href="{dl}{m['asset']}">받기 ({m['size'] / 1e6:.1f}MB)</a><a href="{html.escape(m['home'])}">배포처</a></p>
</article>""")
        bundle = f"{dl}bundle-{g['id']}.zip"
        cards.append(f"<section><h2>{html.escape(g['name'])} <small>{html.escape(g['note'])}</small> <a class=\"bundle\" href=\"{bundle}\">이 묶음 한 번에 받기</a></h2><div class=\"grid\">{''.join(cs)}</div></section>")
    css = """
:root{color-scheme:light dark;--bg:light-dark(#f6f4ef,#171614);--ink:light-dark(#1d1c1a,#eeeae2);--mut:light-dark(#6b675f,#a29d92);--line:light-dark(#dcd7cc,#34312c);--card:light-dark(#fffdf8,#201f1c);--acc:light-dark(#b3471d,#f08a5d);--okb:light-dark(#e3efe2,#23331f);--okf:light-dark(#2f5a2c,#a9d3a2);--nob:light-dark(#f6e2dc,#3b221b);--nof:light-dark(#8a2f16,#f0a48c)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif}
header{padding:40px 28px 8px;max-width:1280px;margin:auto}header h1{margin:0 0 6px;font-size:26px}header p{margin:4px 0;color:var(--mut)}
.bar{position:sticky;top:0;z-index:2;background:var(--bg);border-bottom:1px solid var(--line);padding:10px 28px}.bar div{max-width:1280px;margin:auto;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.bar button{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:5px 12px;cursor:pointer;font:inherit}.bar button.on{background:var(--ink);color:var(--bg)}
.bar label{margin-left:auto;color:var(--mut)}
main{max-width:1280px;margin:auto;padding:0 28px 60px}section h2{font-size:19px;margin:34px 0 12px;display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}section h2 small{color:var(--mut);font-weight:400;font-size:14px}
.bundle{margin-left:auto;font-size:14px;font-weight:500;color:var(--acc)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px;display:flex;flex-direction:column;gap:6px}
.card .top{display:flex;justify-content:space-between;align-items:baseline}.card h3{margin:0;font-size:16px}.card h3 small{margin-left:8px;color:var(--mut);font-weight:400;font-size:13px}
.tag{font-size:12px;color:var(--mut);border:1px solid var(--line);border-radius:999px;padding:1px 8px}
.big{font-family:var(--f),system-ui;font-size:calc(var(--sz,34px));line-height:1.25;margin:8px 0 2px;word-break:keep-all}
.ladder{font-family:var(--f);font-size:26px;letter-spacing:.06em;margin:0;color:var(--ink)}.ladder span{margin-right:4px}
.why{margin:4px 0 0;color:var(--ink)}.meta{margin:0;color:var(--mut);font-size:13px}
.badges{margin:2px 0;display:flex;flex-wrap:wrap;gap:4px}.badges b{font-weight:500;font-size:11.5px;padding:1px 7px;border-radius:6px}
.ok{background:var(--okb);color:var(--okf)}.no{background:var(--nob);color:var(--nof)}
.links{display:flex;gap:14px;margin:6px 0 0}.links a{color:var(--acc);font-weight:600;text-decoration:none}
footer{max-width:1280px;margin:auto;padding:0 28px 40px;color:var(--mut);font-size:13px}
"""
    js = """
const bs=[...document.querySelectorAll('.bar button')];bs.forEach(b=>b.onclick=()=>{bs.forEach(x=>x.classList.toggle('on',x===b));const k=b.dataset.k;document.querySelectorAll('section').forEach(s=>s.hidden=k!=='all'&&s.dataset.g!==k)});
document.querySelector('#sz').oninput=e=>document.documentElement.style.setProperty('--sz',e.target.value+'px');
"""
    tabs = '<button class="on" data-k="all">전체</button>' + ''.join(f'<button data-k="{g["id"]}">{html.escape(g["name"])}</button>' for g in groups)
    secs = ''.join(c.replace('<section>', f'<section data-g="{g["id"]}">', 1) for c, g in zip(cards, [g for g in groups if any(m['group'] == g['id'] for m in fonts)]))
    total = sum(m['size'] for m in fonts)
    return f"""<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>포테 폰트 모음</title><meta name="claude:search" content="MV·만화·썸네일 편집용 상업용 무료 한글·일본어·영문 글꼴을 굵기별 미리보기로 둘러보고 글꼴마다 받는 폰트 견본집이에요. 고딕·명조·제목용·도트 글꼴을 묶음별 탭으로 나누어 카드로 보여 주고, 라이선스 배지와 받기 링크가 붙어 있어요."><style>{''.join(faces)}{css}</style></head><body>
<header><h1>포테 폰트 모음 <small style="font-weight:400;color:var(--mut)">{tag}</small></h1>
<p>MV·만화·썸네일에 쓰기 좋은 상업용 무료 글꼴 {len(fonts)}종이에요. 모두 파일을 다시 나눠 주는 것까지 허락된 글꼴만 골랐어요.</p>
<p>필요한 것만 [받기]로 받으세요. 프로그램 설치 파일에는 들어 있지 않아요. 전부 받으면 약 {total / 1e6:.0f}MB예요.</p></header>
<div class="bar"><div>{tabs}<label>글자 크기 <input id="sz" type="range" min="20" max="72" value="34"></label></div></div>
<main>{secs}</main>
<footer>미리보기는 보기 글귀에 쓰인 글자만 담아 가볍게 만들었어요. 글꼴 파일을 돈 받고 파는 것만 빼면 결과물은 상업적으로 써도 돼요. 이 안내는 법률 자문이 아니에요. 자세한 조건은 각 묶음 안의 라이선스 원문을 따르세요.</footer>
<script>{js}</script></body></html>"""


def licenses_md(fonts, tag, repo):
    rows = ['| 글꼴 | 묶음 | 만든 곳 | 라이선스 | 굵기 | 받은 날 | 배포처 |', '|---|---|---|---|---|---|---|']
    gname = {g['id']: g['name'] for g in CAT['groups']}
    for m in fonts:
        rows.append(f"| {m['name']} ({m['en']}) | {gname[m['group']]} | {m['maker']} | {m['license']} | {', '.join(map(str, m['weights']))} | {m['fetched']} | {m['home']} |")
    return f"""# 포테 폰트 모음 {tag} 라이선스 정리

용도별로 모두 써도 돼요: 인쇄 O · 영상 O · 웹 O · 앱에 넣기 O · 포장·제품 O · 로고(BI/CI) O · 고쳐 쓰기 O (고친 글꼴은 이름을 바꿔야 해요).
안 되는 것: 글꼴 파일 자체를 돈 받고 팔기. 파일을 남에게 줄 때는 라이선스 파일을 함께 줘야 해요.

- OFL-1.1: SIL 오픈 폰트 라이선스 1.1 (https://openfontlicense.org)
- Gyun-1.0: 균 글꼴 라이선스 1.0 (https://github.com/ssayuz/gyun-fonts/blob/main/LICENSE.md) — 판매 말고는 모두 자유, 재배포할 때 라이선스·저작권 문구 함께

라이선스 원문은 각 글꼴 묶음(zip) 안에 들어 있어요. 이 정리는 법률 자문이 아니에요.

{chr(10).join(rows)}

받는 곳: https://github.com/{repo}/releases/tag/{tag}
"""


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    only = set(sys.argv[1:])
    day = datetime.date.today().isoformat()
    repo = os.environ.get('GITHUB_REPOSITORY', 'harp1455/Potato-editor')
    done, failed = [], []
    for m in CAT['fonts']:
        if only and m['id'] not in only:
            continue
        try:
            done.append(build_one(dict(m), day))
        except Exception as e:
            log(f"  ✗ {m['id']}: {e}")
            failed.append((m['id'], str(e)))
    tag = CAT['tag']
    for g in CAT['groups']:
        items = [m for m in done if m['group'] == g['id']]
        if not items:
            continue
        with zipfile.ZipFile(OUT / f"bundle-{g['id']}.zip", 'w', zipfile.ZIP_DEFLATED) as z:
            for m in items:
                with zipfile.ZipFile(OUT / m['asset']) as one:
                    for n in one.namelist():
                        z.writestr(f"{g['name']}/{n}", one.read(n))
    (OUT / 'board.html').write_text(board(done, tag, repo), 'utf-8')
    (OUT / 'LICENSES.md').write_text(licenses_md(done, tag, repo), 'utf-8')
    idx = [{k: v for k, v in m.items() if k not in ('preview', 'src')} for m in done]
    (OUT / 'index.json').write_text(json.dumps({'tag': tag, 'groups': CAT['groups'], 'fonts': idx, 'failed': failed}, ensure_ascii=False, indent=1), 'utf-8')
    gname = {g['id']: g['name'] for g in CAT['groups']}
    notes = [f"MV·만화·썸네일 편집에 쓰기 좋은 **상업용 무료 글꼴 {len(done)}종**이에요. 포테 스튜디오 설치 파일에는 들어 있지 않고, 필요한 사람만 골라 받으면 돼요.", '',
             '- 글꼴 하나만: 아래 파일 목록에서 `묶음-글꼴이름.zip`을 받으세요.', '- 종류별로 한 번에: `bundle-…zip` (kr-gothic 한글 고딕, kr-myeongjo 한글 명조, kr-display 한글 제목·만화, jp 일본어, latin 영문)',
             '- 미리보기: `board.html`을 받아 브라우저로 열면 모든 글꼴을 굵기별로 볼 수 있어요.', '- 쓰는 법: 글꼴 파일을 두 번 눌러 설치하거나, 포테 스튜디오 글꼴 칸의 "글꼴 파일 넣기…"로 넣으세요.',
             '- 라이선스: 결과물(영상·만화·썸네일·인쇄)은 상업적으로 써도 돼요. 글꼴 파일 자체를 파는 것만 안 돼요. 자세한 건 `LICENSES.md`와 각 zip 안의 원문을 보세요.', '']
    for g in CAT['groups']:
        items = [m for m in done if m['group'] == g['id']]
        if items:
            notes.append(f"**{g['name']}**: " + ', '.join(f"{m['name']}({m['nweights']}굵기)" for m in items))
            notes.append('')
    (OUT / 'notes.md').write_text('\n'.join(notes), 'utf-8')
    log(f'\n끝: {len(done)}종 성공, {len(failed)}종 실패')
    for i, e in failed:
        log(f'  실패 {i}: {e}')
    if failed and os.environ.get('FONTS_STRICT') == '1':
        sys.exit(1)


if __name__ == '__main__':
    main()
