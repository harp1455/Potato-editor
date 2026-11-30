// 고급 보정 (8.x 고급 보정에서 옮김): 색깔별(HSL)·레벨·채널 곡선·필터 파일(.cube)·분할 톤·색 바램·또렷하게·필름 알갱이·다른 그림 색에 맞추기
// 예전 보정(밝기·톤·곡선 등)은 지금처럼 그릴 때 필터로 입히고, 새 보정은 그래픽카드(WebGL2)로 한 번 계산해 둔 그림을 써요.
// 값은 보정(adj)에 숫자로만 남아요. 원본 그림은 그대로이고, 새 값이 없는 예전 작업은 예전과 똑같이 그려요.
import { state, ensureBitmap, emit } from '../core/store.js';

// 곡선: 밝기 0, 25, 50, 75, 100%인 곳이 각각 얼마나 밝아질지 다섯 점으로 정해요. 점 사이는 부드럽게 이어요.
export const CURVE0 = [0, 0.25, 0.5, 0.75, 1];
export function curveAt(cu, v) {
  if (!cu) return v;
  const t = Math.min(3.9999, Math.max(0, v * 4)), i = Math.floor(t), f = t - i, p0 = cu[Math.max(0, i - 1)], p1 = cu[i], p2 = cu[i + 1], p3 = cu[Math.min(4, i + 2)];
  return Math.min(1, Math.max(0, 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f)));
}
// ---- 새 보정 값 ----
// hsl = 8색 × [색조, 채도, 밝기] (24칸, -100~100) · lv·lvR·lvG·lvB = 레벨 [입력 검정, 중간, 입력 흰색, 출력 검정, 출력 흰색] (0~255)
// cr·cg·cb = 빨강·초록·파랑 곡선 (곡선과 같은 다섯 점) · clarity 또렷하게 · grain·grainSz 필름 알갱이·크기 · fade 색 바램
// stA·stSh·stHi·stBal 분할 톤 (세기·어두운 곳 색·밝은 곳 색·균형) · lut·lutN·lutA 필터 파일(보관함에 숨겨 둔 그림 id·이름·세기)
// cm·cmA·cmRef·cmS 다른 그림 색에 맞추기 (Lab 배율·더하기 6개, 세기, 기준 이름, 기준 그림의 색 통계 6개)
export const BANDS = [['빨강', '#e5484d', 0, 25], ['주황', '#f08c2e', 30, 25], ['노랑', '#e7c32b', 60, 35], ['초록', '#46a758', 120, 55], ['청록', '#2bb7c9', 180, 50], ['파랑', '#3e63dd', 235, 40], ['보라', '#8e4ec6', 275, 30], ['자주', '#d6409f', 315, 30]];
export const LV0 = [0, 1, 255, 0, 255];
export const CHS = [['', 'RGB'], ['R', '빨강'], ['G', '초록'], ['B', '파랑']];   // 채널: 곡선 키 = curve·cr·cg·cb, 레벨 키 = lv·lvR·lvG·lvB
export const curveKey = ch => (ch ? 'c' + ch.toLowerCase() : 'curve');
export const ST0 = { stSh: '#1f5f8b', stHi: '#ffb05c' };
export const GRAIN0 = 1.5;
const same = (v, d) => !v || v.length !== d.length || v.every((x, i) => Math.abs(x - d[i]) < 1e-3);
export const lvSame = v => same(v, LV0);
export const cuSame = v => same(v, CURVE0);
export const hslSame = v => !v || !v.some(Boolean);
const tabOn = a => ['lv', 'lvR', 'lvG', 'lvB'].some(k => !lvSame(a[k])) || ['cr', 'cg', 'cb'].some(k => !cuSame(a[k]));
export const cmOn = a => !!(a && a.cm && a.cm.length === 6 && (a.cmA ?? 100) > 0);
const postOn = a => tabOn(a) || !hslSame(a.hsl) || !!(a.clarity || a.grain || a.fade || a.stA || (a.lut && (a.lutA ?? 100) > 0));
export const advOn = a => !!a && (postOn(a) || cmOn(a));
export const ADV_KEYS = ['hsl', 'lv', 'lvR', 'lvG', 'lvB', 'cr', 'cg', 'cb', 'clarity', 'grain', 'grainSz', 'fade', 'stA', 'stSh', 'stHi', 'stBal', 'lut', 'lutN', 'lutA', 'cm', 'cmA', 'cmRef', 'cmS'];
export const CM_KEYS = ['cm', 'cmA', 'cmRef', 'cmS'];
const postKey = a => JSON.stringify(['hsl', 'lv', 'lvR', 'lvG', 'lvB', 'cr', 'cg', 'cb', 'clarity', 'grain', 'grainSz', 'fade', 'stA', 'stSh', 'stHi', 'stBal', 'lut', 'lutA'].map(k => a[k] ?? null));
const cmKey = a => (cmOn(a) ? a.cm.join(',') + '@' + (a.cmA ?? 100) : '');
// 처음 값과 같은 새 보정 값을 빼요 (고쳐서 돌려줘요). 세기 0은 남겨요
export function tidyAdv(o) {
  for (const k of ['lv', 'lvR', 'lvG', 'lvB']) if (o[k] && lvSame(o[k])) delete o[k];
  for (const k of ['cr', 'cg', 'cb']) if (o[k] && cuSame(o[k])) delete o[k];
  if (o.hsl && hslSame(o.hsl)) delete o.hsl;
  if (!o.grain) delete o.grainSz;
  if (!o.stA) { delete o.stSh; delete o.stHi; delete o.stBal; }
  if (!o.lut) { delete o.lutN; delete o.lutA; } else if (o.lutA === 100) delete o.lutA;
  if (!o.cm) { delete o.cmA; delete o.cmRef; delete o.cmS; } else if (o.cmA === 100) delete o.cmA;
  return o;
}
// 레벨 한 칸: 0~1 값을 [입력 검정, 중간, 입력 흰색, 출력 검정, 출력 흰색]으로
export function lvAt(L, x) {
  if (!L) return x;
  const t = Math.min(1, Math.max(0, (x * 255 - L[0]) / Math.max(1, L[2] - L[0])));
  return (L[3] + Math.pow(t, 1 / Math.min(9.99, Math.max(0.1, L[1]))) * (L[4] - L[3])) / 255;
}
// 레벨·채널 곡선을 채널마다 표 하나로 (0~255)
function tableOf(a) {
  const px = new Uint8Array(256 * 4), chs = [['R', 'cr'], ['G', 'cg'], ['B', 'cb']];
  for (let i = 0; i < 256; i++) {
    const m = lvAt(a.lv, i / 255);
    chs.forEach(([c, k], j) => { px[i * 4 + j] = Math.round(curveAt(cuSame(a[k]) ? null : a[k], lvAt(a['lv' + c], m)) * 255); });
    px[i * 4 + 3] = 255;
  }
  return px;
}
const hexRgb = s => { const n = parseInt(String(s || '#000').replace('#', ''), 16) || 0; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

// ---- 그래픽카드 계산 ----
const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
// 1단계: 색 (색 맞추기 → 레벨·채널 곡선 → 색깔별 → 필터 파일 → 분할 톤 → 색 바램)
const FS1 = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o;
uniform sampler2D tex; uniform sampler2D tab; uniform int uTab; uniform sampler3D lut3; uniform float uCubeA, uCubeN;
uniform int uHslOn; uniform vec3 uHsl[8]; uniform vec2 uBand[8];
uniform int uSt; uniform vec3 uStSh, uStHi; uniform float uStBal, uStA, uFade, uCmA; uniform vec3 uCmK, uCmO; uniform int uPre;
float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 s2l(vec3 c){ return mix(c / 12.92, pow((max(c, 0.0) + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 l2s(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
const vec3 WP = vec3(0.95047, 1.0, 1.08883);
vec3 rgb2lab(vec3 c){
  vec3 x = s2l(clamp(c, 0.0, 1.0)) * mat3(0.4124564, 0.3575761, 0.1804375, 0.2126729, 0.7151522, 0.0721750, 0.0193339, 0.1191920, 0.9503041) / WP;
  vec3 f = mix(x * 7.787 + 16.0/116.0, pow(max(x, 0.0), vec3(1.0/3.0)), step(0.008856, x));
  return vec3(116.0 * f.y - 16.0, 500.0 * (f.x - f.y), 200.0 * (f.y - f.z));
}
vec3 lab2rgb(vec3 L){
  float fy = (L.x + 16.0) / 116.0; vec3 f = vec3(fy + L.y / 500.0, fy, fy - L.z / 200.0);
  vec3 x = mix((f - 16.0/116.0) / 7.787, f * f * f, step(0.206893, f)) * WP;
  return l2s(clamp(x * mat3(3.2404542, -1.5371385, -0.4985314, -0.9692660, 1.8760108, 0.0415560, 0.0556434, -0.2040259, 1.0572252), 0.0, 1.0));
}
vec3 rgb2hsl(vec3 c){
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), l = (mx + mn) * 0.5, d = mx - mn;
  if (d < 1e-5) return vec3(0.0, 0.0, l);
  float s = l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn), h;
  if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0); else if (mx == c.g) h = (c.b - c.r) / d + 2.0; else h = (c.r - c.g) / d + 4.0;
  return vec3(h / 6.0, s, l);
}
float hue2(float p, float q, float t){ t = fract(t); if (t < 1.0/6.0) return p + (q - p) * 6.0 * t; if (t < 0.5) return q; if (t < 2.0/3.0) return p + (q - p) * (2.0/3.0 - t) * 6.0; return p; }
vec3 hsl2rgb(vec3 h){ if (h.y < 1e-5) return vec3(h.z); float q = h.z < 0.5 ? h.z * (1.0 + h.y) : h.z + h.y - h.z * h.y, p = 2.0 * h.z - q; return vec3(hue2(p, q, h.x + 1.0/3.0), hue2(p, q, h.x), hue2(p, q, h.x - 1.0/3.0)); }
vec3 softl(vec3 b, vec3 t){ return mix(2.0*b*t + b*b*(1.0 - 2.0*t), sqrt(max(b, 0.0))*(2.0*t - 1.0) + 2.0*b*(1.0 - t), step(0.5, t)); }
void main(){
  vec4 s = texture(tex, uv); vec3 c = s.rgb;
  if (uCmA > 0.0) c = mix(c, lab2rgb(rgb2lab(c) * uCmK + uCmO), uCmA);
  if (uTab == 1) { vec3 k = clamp(c, 0.0, 1.0) * (255.0/256.0) + 0.5/256.0; c = vec3(texture(tab, vec2(k.r, 0.5)).r, texture(tab, vec2(k.g, 0.5)).g, texture(tab, vec2(k.b, 0.5)).b); }
  if (uHslOn == 1) {
    vec3 h = rgb2hsl(clamp(c, 0.0, 1.0));
    if (h.y > 0.0) {
      float dh = 0.0, ds = 0.0, dl = 0.0;
      for (int i = 0; i < 8; i++) {
        float dist = abs(fract(h.x - uBand[i].x + 0.5) - 0.5) * 360.0, w = clamp(1.0 - dist / uBand[i].y, 0.0, 1.0); w = w*w*(3.0 - 2.0*w);
        dh += w * uHsl[i].x; ds += w * uHsl[i].y; dl += w * uHsl[i].z;
      }
      float cw = smoothstep(0.0, 0.25, h.y);
      h.x = fract(h.x + dh * 30.0 / 360.0 * cw); h.y = clamp(h.y * (1.0 + ds * cw), 0.0, 1.0); h.z = clamp(h.z + dl * 0.22 * cw * (1.0 - abs(2.0*h.z - 1.0)), 0.0, 1.0);
      c = hsl2rgb(h);
    }
  }
  if (uCubeA > 0.0) { vec3 k = clamp(c, 0.0, 1.0) * ((uCubeN - 1.0) / uCubeN) + 0.5 / uCubeN; c = mix(c, texture(lut3, k).rgb, uCubeA); }
  if (uSt == 1) {
    float Y = luma(c), mid = 0.5 + uStBal * 0.35;
    c = mix(c, softl(clamp(c, 0.0, 1.0), uStSh), (1.0 - smoothstep(0.0, mid, Y)) * uStA);
    c = mix(c, softl(clamp(c, 0.0, 1.0), uStHi), smoothstep(mid, 1.0, Y) * uStA);
  }
  if (uFade > 0.0) c = c * (1.0 - uFade * 0.22) + uFade * 0.12;
  c = clamp(c, 0.0, 1.0);
  o = uPre == 1 ? vec4(c * s.a, s.a) : vec4(c, s.a);
}`;
// 또렷하게에 쓰는 넓게 흐린 그림: 1단계 결과를 작게 줄이고(칸마다 평균) 작은 그림에서 한 번 더 흐려요. 큰 그림 전체를 여러 번 읽지 않아서 빨라요
const FSD = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D tex; uniform vec2 uStep; uniform int uN;
void main(){
  vec4 s = vec4(0.0); float h = float(uN) * 0.5 - 0.5;
  for (int y = 0; y < 12; y++) { if (y >= uN) break; for (int x = 0; x < 12; x++) { if (x >= uN) break; s += texture(tex, uv + (vec2(float(x), float(y)) - h) * uStep); } }
  o = s / float(uN * uN);
}`;
const FSB = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D tex; uniform vec2 px;
void main(){
  vec4 b = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) b += texture(tex, uv + vec2(float(x), float(y)) * px) * ((x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0));
  o = b / 16.0;
}`;
// 2단계: 또렷하게(넓게 흐린 그림과의 차이를 키워요)·필름 알갱이. 1단계 결과는 곱한 알파로 받아요 (투명한 가장자리에 검은 테가 안 생기게)
const FS2 = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D tex; uniform sampler2D blr; uniform float uClar, uGrain, uGs, uGa, uH; uniform vec2 uOrg; uniform uint uSeed;
float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p){ uvec2 q = uvec2(ivec2(p) + 1048576); uint h = q.x * 1597334677u ^ q.y * 3812015801u ^ uSeed; h = h * 747796405u + 2891336453u; h ^= h >> 16; h *= 2246822519u; h ^= h >> 13; return float(h & 16777215u) / 16777215.0; }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
vec3 unp(vec4 v, vec3 d){ return v.a > 0.002 ? v.rgb / v.a : d; }
void main(){
  vec4 s = texture(tex, uv); float a = s.a; vec3 c = unp(s, vec3(0.0));
  if (uClar != 0.0) {
    vec3 bl = unp(texture(blr, uv), c); float Y = luma(c), w = 1.0 - pow(abs(2.0 * Y - 1.0), 2.0);
    c += (c - bl) * uClar * 0.8 * w;
  }
  if (uGrain > 0.0) {
    vec2 p = (vec2(gl_FragCoord.x, uH - gl_FragCoord.y) + uOrg) / uGs;
    float n = vnoise(p) * 0.6 + vnoise(p * 2.13 + 7.1) * 0.4, Y = luma(clamp(c, 0.0, 1.0));
    c += (n - 0.5) * uGrain * 0.22 * uGa * (1.0 - 0.55 * abs(2.0 * Y - 1.0));
  }
  o = vec4(clamp(c, 0.0, 1.0), a);
}`;
const G = { gl: null, cv: null, p1: null, p2: null, pd: null, pb: null, vao: null, tab: null, t1: null, s1: null, s2: null, fb: null, w: 0, h: 0, sw: 0, sh: 0, max: 4096, src: new Map(), cubes: new Map() };
export const glOk = () => !!gl0();
export const glMax = () => (gl0() ? G.max : 4096);
function gl0() {
  if (G.gl) return G.gl;
  if (G.gl === false) return null;
  try {
    const cv = document.createElement('canvas'), gl = cv.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false, alpha: true });
    if (!gl) throw new Error('webgl2');
    const mk = fs => {
      const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
      const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, a.name); }
      return { p, u };
    };
    G.p1 = mk(FS1); G.p2 = mk(FS2); G.pd = mk(FSD); G.pb = mk(FSB);
    G.vao = gl.createVertexArray(); gl.bindVertexArray(G.vao);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    G.tab = tex2(gl, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); G.fb = gl.createFramebuffer();
    G.cube0 = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, G.cube0); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, 1, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(3)); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);   // 필터 파일이 없을 때 붙여 두는 빈 표 (경고가 안 뜨게)
    G.max = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    // 그래픽카드가 쉬면(드라이버 재시작 등) 다음에 처음부터 다시 만들어요
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); G.gl = null; G.src.clear(); G.cubes.clear(); G.t1 = G.s1 = G.s2 = null; G.w = G.h = G.sw = G.sh = 0; done.clear(); donePx = 0; setTimeout(emit, 300); });
    G.cv = cv; G.gl = gl; return gl;
  } catch (e) { console.warn('고급 보정을 쓸 수 없어요', e); G.gl = false; return null; }
}
function tex2(gl, mips) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
// 계산에 넣는 그림을 그래픽카드에 올려 둬요. 같은 이름이면 다시 안 올려요 (최근 4장). make() = 캔버스를 만드는 일 (올릴 때만 불러요)
function upload(gl, key, make) {
  const hit = key && G.src.get(key); if (hit) { G.src.delete(key); G.src.set(key, hit); return hit; }
  const im = make(); if (!im) return null;
  const t = tex2(gl, false);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  if (!key) return t;
  G.src.set(key, t);
  while (G.src.size > 4) { const k = G.src.keys().next().value; gl.deleteTexture(G.src.get(k)); G.src.delete(k); }
  return t;
}
// ---- 필터 파일 (.cube 3D LUT) ----
// 읽은 표는 PNG 그림(가로 n, 세로 n×n)으로 보관함에 숨겨 둬요: 작업 저장·백업·다른 작업에 그대로 따라가요
export function parseCube(text) {   // .cube 글 → { n, u8 (RGB, 빨강이 가장 빨리 바뀜) } (33보다 크면 33으로 줄여요)
  let n = 0, lo = [0, 0, 0], hi = [1, 1, 1]; const v = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const ln = raw.trim(); if (!ln || ln[0] === '#') continue;
    const m = ln.split(/\s+/);
    if (m[0] === 'LUT_3D_SIZE') n = +m[1]; else if (m[0] === 'LUT_1D_SIZE') throw new Error('1d');
    else if (m[0] === 'DOMAIN_MIN') lo = m.slice(1, 4).map(Number); else if (m[0] === 'DOMAIN_MAX') hi = m.slice(1, 4).map(Number);
    else if (/^[-+0-9.eE]/.test(m[0]) && m.length >= 3) v.push(+m[0], +m[1], +m[2]);
  }
  if (!(n >= 2 && n <= 129) || v.length < n * n * n * 3) throw new Error('bad');
  const f = (c, x) => Math.min(1, Math.max(0, (x - lo[c]) / ((hi[c] - lo[c]) || 1)));
  const M = Math.min(n, 33), u8 = new Uint8Array(M * M * M * 3), at = (r, g, b, c) => v[((b * n + g) * n + r) * 3 + c];
  for (let b = 0; b < M; b++) for (let g = 0; g < M; g++) for (let r = 0; r < M; r++) {
    const fr = r * (n - 1) / (M - 1), fg = g * (n - 1) / (M - 1), fb = b * (n - 1) / (M - 1), r0 = Math.floor(fr), g0 = Math.floor(fg), b0 = Math.floor(fb);
    const r1 = Math.min(n - 1, r0 + 1), g1 = Math.min(n - 1, g0 + 1), b1 = Math.min(n - 1, b0 + 1), tr = fr - r0, tg = fg - g0, tb = fb - b0;
    for (let c = 0; c < 3; c++) {
      const L = (rr, gg, bb) => at(rr, gg, bb, c), x00 = L(r0, g0, b0) * (1 - tr) + L(r1, g0, b0) * tr, x10 = L(r0, g1, b0) * (1 - tr) + L(r1, g1, b0) * tr;
      const x01 = L(r0, g0, b1) * (1 - tr) + L(r1, g0, b1) * tr, x11 = L(r0, g1, b1) * (1 - tr) + L(r1, g1, b1) * tr;
      u8[((b * M + g) * M + r) * 3 + c] = Math.round(f(c, (x00 * (1 - tg) + x10 * tg) * (1 - tb) + (x01 * (1 - tg) + x11 * tg) * tb) * 255);
    }
  }
  return { n: M, u8 };
}
export function cubePng(L) {
  const c = document.createElement('canvas'); c.width = L.n; c.height = L.n * L.n;
  const g = c.getContext('2d'), d = g.createImageData(c.width, c.height);
  for (let i = 0, j = 0; i < L.u8.length; i += 3, j += 4) { d.data[j] = L.u8[i]; d.data[j + 1] = L.u8[i + 1]; d.data[j + 2] = L.u8[i + 2]; d.data[j + 3] = 255; }
  g.putImageData(d, 0, 0); return new Promise(r => c.toBlob(r, 'image/png'));
}
// 필터 파일의 표: 아직 못 읽었으면 null(읽은 뒤 다시 그려요), 파일이 없어졌으면 false
const cubes = new Map();
export function cubeOf(id) {
  if (cubes.has(id)) return cubes.get(id);
  const b = state.bitmaps.get(id);
  if (!b) { ensureBitmap(id).then(x => { if (!x) { cubes.set(id, false); emit(); } }); return null; }
  const n = b.width; if (n < 2 || b.height !== n * n) { cubes.set(id, false); return false; }
  const c = document.createElement('canvas'); c.width = n; c.height = n * n; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0);
  const d = g.getImageData(0, 0, n, n * n).data, u8 = new Uint8Array(n * n * n * 3);
  for (let i = 0, j = 0; j < d.length; i += 3, j += 4) { u8[i] = d[j]; u8[i + 1] = d[j + 1]; u8[i + 2] = d[j + 2]; }
  const L = { n, u8 }; cubes.set(id, L); return L;
}
function cubeTex(gl, id, L) {
  const t0 = G.cubes.get(id); if (t0) return t0;
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, t);
  for (const [p, q] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, p, q);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, L.n, L.n, L.n, 0, gl.RGB, gl.UNSIGNED_BYTE, L.u8); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  G.cubes.set(id, t); return t;
}
// 필터 파일을 아직 못 읽었는지 (그럼 계산한 그림을 남겨 두지 않아요)
export const cubeWait = a => !!(a && a.lut && cubeOf(a.lut) === null);
const seedOf = s => { let x = 2166136261; for (const ch of String(s || '')) x = Math.imul(x ^ ch.charCodeAt(0), 16777619); return x >>> 0; };

// 새 보정을 입힌 캔버스 (W×H). 그래픽카드를 못 쓰면 null.
// inKey = 넣는 그림의 이름 (같으면 그래픽카드에 올린 것을 다시 써요), make() = 넣는 그림(W×H 캔버스)을 만드는 일
// o = { pre: 색 맞추기만, px: 이 그림 1칸이 그림판 몇 칸인지, ref: 또렷하게의 기준 길이(그림 전체의 짧은 변), org: [x, y] 알갱이 자리, seed }
export function advRun(inKey, make, W, H, a, o = {}) {
  const gl = gl0(); if (!gl || W < 1 || H < 1 || W > G.max || H > G.max) return null;
  const src = upload(gl, inKey, make); if (!src) return null;
  const pre = !!o.pre, v = k => (pre ? 0 : a[k] || 0);
  const clar = v('clarity') / 100, grain = v('grain') / 100, two = !pre && (clar || grain);
  if (G.cv.width !== W || G.cv.height !== H) { G.cv.width = W; G.cv.height = H; }
  gl.bindVertexArray(G.vao); gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0);
  // 텍스처를 새로 만들거나 채우는 일은 먼저 (만들 때 0번 자리에 붙어서, 뒤에 넣는 그림을 붙여야 해요)
  if (two && (!G.t1 || G.w !== W || G.h !== H)) { if (G.t1) gl.deleteTexture(G.t1); G.t1 = tex2(gl, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); G.w = W; G.h = H; }
  // 또렷하게: 흐린 그림은 '넓이(R)의 절반' 크기 칸마다 하나씩인 작은 그림으로 (넓이 = 그림 전체의 짧은 변의 2%)
  const R = Math.max(2, (o.ref || Math.min(W, H)) * 0.02), q = Math.max(1, R / 2), sw = Math.max(1, Math.round(W / q)), sh = Math.max(1, Math.round(H / q));
  if (clar && (!G.s1 || G.sw !== sw || G.sh !== sh)) { for (const k of ['s1', 's2']) { if (G[k]) gl.deleteTexture(G[k]); G[k] = tex2(gl, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); } G.sw = sw; G.sh = sh; }
  const tab = !pre && tabOn(a);
  if (tab) { gl.bindTexture(gl.TEXTURE_2D, G.tab); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, tableOf(a)); }
  // 1단계
  const P1 = G.p1, u = P1.u; gl.useProgram(P1.p);
  gl.bindTexture(gl.TEXTURE_2D, src); gl.uniform1i(u.tex, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, G.tab); gl.uniform1i(u.tab, 1); gl.uniform1i(u.uTab, tab ? 1 : 0);
  const hs = !pre && !hslSame(a.hsl) && a.hsl.length === 24; gl.uniform1i(u.uHslOn, hs ? 1 : 0);
  if (hs) {
    const h = new Float32Array(24), bd = new Float32Array(16);
    BANDS.forEach((B, i) => { for (let k = 0; k < 3; k++) h[i * 3 + k] = (a.hsl[i * 3 + k] || 0) / 100; bd[i * 2] = B[2] / 360; bd[i * 2 + 1] = B[3]; });
    gl.uniform3fv(u.uHsl, h); gl.uniform2fv(u.uBand, bd);
  }
  const cube = !pre && a.lut && (a.lutA ?? 100) > 0 ? cubeOf(a.lut) : null;
  gl.uniform1f(u.uCubeA, cube ? Math.min(1, Math.max(0, (a.lutA ?? 100) / 100)) : 0); gl.uniform1f(u.uCubeN, cube ? cube.n : 2);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, cube ? cubeTex(gl, a.lut, cube) : G.cube0); gl.uniform1i(u.lut3, 2); gl.activeTexture(gl.TEXTURE0);
  const st = !pre && a.stA > 0; gl.uniform1i(u.uSt, st ? 1 : 0);
  if (st) { gl.uniform3fv(u.uStSh, hexRgb(a.stSh || ST0.stSh)); gl.uniform3fv(u.uStHi, hexRgb(a.stHi || ST0.stHi)); gl.uniform1f(u.uStBal, (a.stBal || 0) / 100); gl.uniform1f(u.uStA, Math.min(1, a.stA / 100)); }
  gl.uniform1f(u.uFade, v('fade') / 100);
  const cm = pre && cmOn(a); gl.uniform1f(u.uCmA, cm ? Math.min(1, (a.cmA ?? 100) / 100) : 0);
  if (cm) { gl.uniform3f(u.uCmK, a.cm[0], a.cm[2], a.cm[4]); gl.uniform3f(u.uCmO, a.cm[1], a.cm[3], a.cm[5]); }
  gl.uniform1i(u.uPre, two ? 1 : 0);
  if (two) { gl.bindFramebuffer(gl.FRAMEBUFFER, G.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, G.t1, 0); }
  else gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, W, H); gl.drawArrays(gl.TRIANGLES, 0, 3);
  // 2단계
  if (two) {
    gl.activeTexture(gl.TEXTURE0);
    if (clar) {   // 작게 줄이기(칸마다 평균) → 작은 그림에서 흐리기
      const n = Math.min(12, Math.max(1, Math.ceil(W / sw / 2)));   // 한 칸을 n×n 곳에서 읽어요 (읽는 곳마다 2×2칸 평균)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, G.s1, 0); gl.viewport(0, 0, sw, sh);
      gl.useProgram(G.pd.p); gl.bindTexture(gl.TEXTURE_2D, G.t1); gl.uniform1i(G.pd.u.tex, 0); gl.uniform2f(G.pd.u.uStep, 1 / sw / n, 1 / sh / n); gl.uniform1i(G.pd.u.uN, n); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, G.s2, 0);
      gl.useProgram(G.pb.p); gl.bindTexture(gl.TEXTURE_2D, G.s1); gl.uniform1i(G.pb.u.tex, 0); gl.uniform2f(G.pb.u.px, 1 / sw, 1 / sh); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const P2 = G.p2, u2 = P2.u; gl.useProgram(P2.p);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, clar ? G.s2 : G.tab); gl.uniform1i(u2.blr, 1);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, G.t1); gl.uniform1i(u2.tex, 0);
    const gs = Math.max(0.05, (a.grainSz || GRAIN0) / (o.px || 1));
    gl.uniform1f(u2.uClar, clar);
    gl.uniform1f(u2.uGrain, grain); gl.uniform1f(u2.uGs, gs); gl.uniform1f(u2.uGa, Math.min(1, gs)); gl.uniform1f(u2.uH, H);   // 알갱이가 1칸보다 작으면(멀리서 볼 때) 섞여 옅어지는 만큼 줄여요
    gl.uniform2f(u2.uOrg, (o.org && o.org[0]) || 0, (o.org && o.org[1]) || 0); gl.uniform1ui(u2.uSeed, seedOf(o.seed));
    gl.viewport(0, 0, W, H); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const out = document.createElement('canvas'); out.width = W; out.height = H; out.getContext('2d').drawImage(G.cv, 0, 0);
  if (!inKey) gl.deleteTexture(src);
  return out;
}
// 계산한 그림: 칸(레이어마다 화면용·내보내기용)마다 마지막 것 하나만 남겨요. 화면을 다시 그릴 때마다(옮기기·확대 등) 계산하지 않게
const done = new Map(); let donePx = 0;
export function advCached(slot, key, f) {
  const hit = done.get(slot); if (hit && hit.key === key) { done.delete(slot); done.set(slot, hit); return hit.c; }
  const c = f(); if (!c) return null;
  if (hit) { donePx -= hit.c.width * hit.c.height; done.delete(slot); }
  done.set(slot, { key, c }); donePx += c.width * c.height;
  while (done.size > 1 && (done.size > 48 || donePx > 40e6)) { const k = done.keys().next().value; donePx -= done.get(k).c.width * done.get(k).c.height; done.delete(k); }
  return c;
}
export const keyOf = a => postKey(a) + '|' + cmKey(a);
export const preKey = cmKey;

// ---- 색 통계 (다른 그림 색에 맞추기) ----
// 기준 그림의 밝기·색 분위기(Lab 색 공간의 평균과 퍼짐)를 다른 그림에 옮겨요 (Reinhard 방식)
function lab(r, g, b) {
  const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const R = f(r), G1 = f(g), B = f(b);
  const x = (0.4124564 * R + 0.3575761 * G1 + 0.1804375 * B) / 0.95047, y = 0.2126729 * R + 0.7151522 * G1 + 0.0721750 * B, z = (0.0193339 * R + 0.1191920 * G1 + 0.9503041 * B) / 1.08883;
  const h = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), fx = h(x), fy = h(y), fz = h(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
// 캔버스·그림 → [L 평균, L 퍼짐, a 평균, a 퍼짐, b 평균, b 퍼짐] (투명한 곳은 빼요). 너무 작으면 null
export function labStats(img) {
  const k = Math.min(1, 256 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), hh = Math.max(1, Math.round(img.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, hh);
  const d = g.getImageData(0, 0, w, hh).data, m = [0, 0, 0], q = [0, 0, 0]; let n = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; const L = lab(d[i], d[i + 1], d[i + 2]); for (let j = 0; j < 3; j++) { m[j] += L[j]; q[j] += L[j] * L[j]; } n++; }
  if (n < 16) return null;
  const out = []; for (let j = 0; j < 3; j++) { m[j] /= n; out.push(Math.round(m[j] * 100) / 100, Math.round(Math.sqrt(Math.max(0, q[j] / n - m[j] * m[j])) * 100) / 100); }
  return out;
}
// 기준 통계 ref, 대상 통계 tgt → Lab 채널마다 [배율, 더하기] × 3 (너무 세게 바뀌지 않게 배율을 묶어요)
export function cmMake(ref, tgt) {
  const lim = [[0.45, 2.2], [0.3, 3], [0.3, 3]], out = [];
  for (let k = 0; k < 3; k++) { const s = Math.min(lim[k][1], Math.max(lim[k][0], ref[k * 2 + 1] / Math.max(0.5, tgt[k * 2 + 1]))); out.push(Math.round(s * 1e4) / 1e4, Math.round((ref[k * 2] - s * tgt[k * 2]) * 100) / 100); }
  return out;
}
// 히스토그램 (레벨·곡선 칸 뒤에 깔아요): 밝기·빨강·초록·파랑마다 256칸
export function histOf(img) {
  const k = Math.min(1, 256 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), hh = Math.max(1, Math.round(img.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, hh);
  const d = g.getImageData(0, 0, w, hh).data, H = { '': new Uint32Array(256), R: new Uint32Array(256), G: new Uint32Array(256), B: new Uint32Array(256), n: 0 };
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; H.R[d[i]]++; H.G[d[i + 1]]++; H.B[d[i + 2]]++; H[''][Math.round(d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722)]++; H.n++; }
  return H;
}
