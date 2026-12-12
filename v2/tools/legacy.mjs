// 8.x의 '캐릭터 움직이기'(src/rig.js)를 2.0 안에서 그대로 쓸 수 있게 묶어요.
// 23만 글자짜리 기능이라 새로 쓰지 않고, 8.x 코드를 그대로 가져와 필요한 바깥 함수만 2.0 것으로 이어 붙여요(src/legacy/shim.js).
// 8.x에서 rig.js를 고치면 2.0에도 그대로 반영돼요.  →  src/legacy/rig.gen.js, rig.gen.css
import { parse } from 'acorn';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), src = join(here, '..', '..', 'src'), out = join(here, '..', 'src', 'legacy');
const read = f => readFileSync(join(src, f), 'utf8');

// 1) rig.js: 8.x 화면에 묶인 '여는 곳' 부분은 빼요 (2.0은 캐릭터 작업실에서 열어요)
let rig = read('rig.js');
const cut = rig.indexOf('/* ---- 여는 곳');
if (cut < 0) throw new Error("rig.js에서 '여는 곳' 표시를 찾지 못했어요");
rig = rig.slice(0, cut);

// 1-2) 2.0에서만 더하는 것. 8.x 파일은 그대로 두고 여기서 덧붙여요. 찾는 글이 없으면(8.x 쪽이 바뀌면) 빌드가 멈춰요
function patch(find, to, what) { if (rig.split(find).length !== 2) throw new Error(`rig.js에서 '${what}' 자리를 찾지 못했어요`); rig = rig.replace(find, () => to); }
// 2.0에서 더한 얼굴 표정: 눈썹 올리기·내리기(brow), 입꼬리 올리기·내리기(smile). 눈·입 상자를 그대로 써요.
patch("pins: {}, blink: 0, mouth: 0 });", "pins: {}, blink: 0, mouth: 0, brow: 0, smile: 0 });", '표정 기본값');
patch("blink: p.blink || 0, mouth: p.mouth || 0 });", "blink: p.blink || 0, mouth: p.mouth || 0, brow: p.brow || 0, smile: p.smile || 0 });", '표정 복사');
patch("o.mouth = L(a.mouth || 0, b.mouth || 0);", "o.mouth = L(a.mouth || 0, b.mouth || 0); o.brow = L(a.brow || 0, b.brow || 0); o.smile = L(a.smile || 0, b.smile || 0);", '표정 사이값');
patch("uniform float u_op; varying vec2 v_uv;\n    float tint;", "uniform float u_op; uniform vec2 u_face; varying vec2 v_uv;\n    float tint;\n    vec2 brow(vec2 uv, vec4 b, float a){ float w = b.z - b.x, h = b.w - b.y; if (w <= 0.0 || uv.x <= b.x - w * 0.3 || uv.x >= b.z + w * 0.3) return uv;\n      float u = (uv.x - (b.x - w * 0.3)) / (w * 1.6), wx = smoothstep(0.0, 0.25, u) * smoothstep(0.0, 0.25, 1.0 - u), yA = b.y - h * 2.0, yB = b.y - h * 0.05;\n      float wy = smoothstep(yA, yA + h * 0.6, uv.y) * (1.0 - smoothstep(yB - h * 0.35, yB, uv.y)); uv.y += a * h * 0.38 * wx * wy; return uv; }\n    vec2 smile(vec2 uv, vec4 b, float a){ float w = b.z - b.x, h = max(b.w - b.y, w * 0.22), px = w * 0.3; if (w <= 0.0 || uv.x <= b.x - px || uv.x >= b.z + px) return uv;\n      float u = (uv.x - (b.x - px)) / (w + 2.0 * px), k = (2.0 * u - 1.0) * (2.0 * u - 1.0), wx = smoothstep(0.0, 0.12, u) * smoothstep(0.0, 0.12, 1.0 - u);\n      float wy = smoothstep(b.y - h * 1.6, b.y - h * 0.3, uv.y) * (1.0 - smoothstep(b.w + h * 0.3, b.w + h * 1.6, uv.y)); uv.y += a * h * 0.7 * k * wx * wy; return uv; }", '표정 셰이더');
patch("void main(){ vec2 uv = v_uv; tint = 0.0;", "void main(){ vec2 uv = v_uv; tint = 0.0; if (u_face.x != 0.0) { uv = brow(uv, u_eye0, u_face.x); uv = brow(uv, u_eye1, u_face.x); } if (u_face.y != 0.0) uv = smile(uv, u_mouth, u_face.y);", '표정 적용');
patch("mo: U('u_mo'),", "mo: U('u_mo'), face: U('u_face'),", '표정 변수');
patch("gl.uniform2f(R.u.blink, 0, 0); gl.uniform4f(R.u.mo, 0, 0, 0, 0);", "gl.uniform2f(R.u.blink, 0, 0); gl.uniform2f(R.u.face, 0, 0); gl.uniform4f(R.u.mo, 0, 0, 0, 0);", '표정 처음값');
patch("gl.uniform4fv(R.u.eye0, eb(0)); gl.uniform4fv(R.u.eye1, eb(1));", "gl.uniform4fv(R.u.eye0, eb(0)); gl.uniform4fv(R.u.eye1, eb(1)); gl.uniform2f(R.u.face, ev.pose.brow || 0, Mo ? (ev.pose.smile || 0) : 0);", '표정 보내기');
patch("'이 시각에 입을 얼마나 벌릴지. 원래 벌린 입은 왼쪽으로 밀면 다물어요') : ''}", "'이 시각에 입을 얼마나 벌릴지. 원래 벌린 입은 왼쪽으로 밀면 다물어요') : ''}${rig.eyes.some(e => e.on !== false) ? rng('눈썹', 'data-rgw=\"brow\"', Math.round((p.brow || 0) * 100), -100, 100, 1, '오른쪽으로 밀면 눈썹이 올라가고(놀람), 왼쪽으로 밀면 내려가요(찡그림)') : ''}${hasMouth ? rng('입꼬리', 'data-rgw=\"smile\"', Math.round((p.smile || 0) * 100), -100, 100, 1, '오른쪽으로 밀면 웃는 입, 왼쪽으로 밀면 처진 입이 돼요') : ''}", '표정 조절 칸');
patch("else if (t.dataset.rgw === 'mouth') p.mouth = v / 100; else p.blink = v / 100;", "else if (t.dataset.rgw === 'mouth') p.mouth = v / 100; else if (t.dataset.rgw === 'brow') p.brow = v / 100; else if (t.dataset.rgw === 'smile') p.smile = v / 100; else p.blink = v / 100;", '표정 값 받기');
patch('  const key = e => {', '  const key = e => {\n    if (window.__rigAway) return;   // 창을 접고 그림판에서 고르는 동안은 단축키를 가로채지 않아요', '단축키 쉬기');
patch('const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(); let used = true;', 'const c = e.ctrlKey || e.metaKey, k = ((deps.keyBase && deps.keyBase(e)) || e.key).toLowerCase(); let used = true;   // 한글 자판이어도 글쇠 자리로 (ㅗ → H, Ctrl+ㅋ → Ctrl+Z)', '한글 자판 단축키');
// (가) 이미지 작업실의 고르는 도구(마법 붓·AI로 고르기 등)로 고른 곳을 '칠한 곳'으로 가져오기
patch('data-rga="sam" title="대충 칠한 곳을 AI가 물체 윤곽에 맞춰 줘요">AI로 윤곽 맞추기</button>', 'data-rga="sam" title="대충 칠한 곳을 AI가 물체 윤곽에 맞춰 줘요">AI로 윤곽 맞추기</button><button class="btn sm" data-rga="fromsel" title="이미지 작업실에서 마법 붓, 올가미, AI로 고르기로 고른 곳을 칠한 곳으로 가져와요">고른 곳 가져오기</button><button class="btn sm" data-rga="pick2" title="이 창을 잠시 접고, 그림판에서 마법 붓·올가미·AI로 고르기로 고른 뒤 돌아와요">그림판에서 고르기</button>', '윤곽 맞추기 단추');
patch("else if (act === 'sam') {", "else if (act === 'pick2') { if (from.pickOutside && await from.pickOutside()) { const b2 = document.querySelector('#modalRoot [data-rga=fromsel]'); if (b2) b2.click(); } return; }\n    else if (act === 'fromsel') { const m = from.selMask ? await from.selMask() : null; if (!m) { toast('이미지 작업실에서 고른 곳이 없어요. 창을 닫고 마법 붓이나 AI로 고르기로 먼저 골라 주세요.'); return; } snap(); if (!st.pm) st.pm = newCanvas(Math.round(rig.W / 2), Math.round(rig.H / 2)); const g = st.pm.getContext('2d'); g.clearRect(0, 0, st.pm.width, st.pm.height); g.drawImage(m, 0, 0, st.pm.width, st.pm.height); g.globalCompositeOperation = 'source-in'; g.fillStyle = 'rgb(255,60,160)'; g.fillRect(0, 0, st.pm.width, st.pm.height); g.globalCompositeOperation = 'source-over'; st.pmAny = true; renderSide(); dirty(); toast('고른 곳을 가져왔어요. 붓으로 더 다듬거나 바로 떼어 낼 수 있어요.'); }\n    else if (act === 'sam') {", '윤곽 맞추기 처리');
// 2.0에서 더한 것: 눌러서 고르기. 부위를 한 번 누르면 AI가 그 부위의 윤곽을 잡아 칠해 줘요. 더 누르면 넓어지고, Alt를 누른 채 누르면 그 자리는 빠져요.
patch("/* ---- 메운 자리를 더 좋은 그림으로:", `// 누른 점들(P = [[x, y, 1(여기) 또는 0(여기는 빼기)], …])로 윤곽을 물어봐요
async function rgSamPoints(rig, P, tk) {
  const { W, H } = rig, E = await rgSamEnc(rig, tk), { s, tw, th } = E, plane = tw * th;
  const r = await rgSamAsk(E, P.map(p => [p[0] * s, p[1] * s, p[2]]), null), m = r.m; let best = -1, bs = -1;
  for (let k = 0; k < r.nm; k++) { let a = 0, ok = true; for (let i = 0; i < plane; i++) if (m[k * plane + i] > 0) a++; if (!a || a > plane * 0.9) continue;
    for (const p of P) { const v = m[k * plane + clamp(Math.round(p[1] * s), 0, th - 1) * tw + clamp(Math.round(p[0] * s), 0, tw - 1)] > 0; if (v !== !!p[2]) ok = false; }   // 누른 점의 뜻(여기 / 빼기)을 지키는 후보를 먼저
    const sc = (r.iou ? r.iou[k] : 0) + (ok ? 1 : 0); if (sc > bs) { bs = sc; best = k; } }
  if (best < 0) return null;
  const bin = new Uint8Array(plane); for (let i = 0; i < plane; i++) bin[i] = m[best * plane + i] > 0 ? 1 : 0;
  return rgUpMask(bin, tw, th, W, H);
}
/* ---- 메운 자리를 더 좋은 그림으로:`, '눌러서 고르기 계산');
patch(`data-rgb="sub" title="Alt를 누른 채 칠해도 돼요">지우기</button>`, `data-rgb="sub" title="Alt를 누른 채 칠해도 돼요">지우기</button><button class="btn sm \${st.brush === 'click' ? 'on' : ''}" data-rgb="click" title="떼고 싶은 부위를 한 번 누르면 AI가 그 부위의 윤곽을 잡아 칠해 줘요. 모자라면 더 눌러 넓히고, Alt를 누른 채 누르면 그 자리는 빠져요. 다 되면 떼어 내기를 눌러요">눌러서 고르기</button>`, '눌러서 고르기 단추');
patch("    if (st.mode === 'part') { const smart = st.brush === 'smart'", `    if (st.mode === 'part' && st.brush === 'click') {
      if (!st.pmAny || !st.pts) st.pts = []; st.pts.push([q.x, q.y, e.altKey ? 0 : 1]); const P = st.pts.slice();
      if (!P.some(p => p[2])) { st.pts.pop(); toast('먼저 떼고 싶은 부위를 눌러 주세요. Alt를 누른 채 누르는 것은 빼고 싶은 자리예요.'); return; }
      busy('AI가 누른 곳의 윤곽을 찾는 중…', async tk => { const N = await rgSamPoints(rig, P, tk); if (!N) { st.pts.pop(); toast('윤곽을 찾지 못했어요. 조금 옆을 눌러 보세요.'); return; } if (!st.pm) st.pm = newCanvas(Math.round(rig.W / 2), Math.round(rig.H / 2)); pmFrom(N); });
      return;
    }
    if (st.mode === 'part') { const smart = st.brush === 'smart'`, '눌러서 고르기 누르기');
patch("      if (st.pmTmp && st.tmpAny) { g.save(); g.globalAlpha = 0.22;", `      if (st.brush === 'click' && st.pts && st.pmAny) for (const p of st.pts) { g.beginPath(); g.arc(X(p[0]), Y(p[1]), 5 * d, 0, 7); g.fillStyle = p[2] ? '#35c46a' : '#e5484d'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5 * d; g.stroke(); }
      if (st.pmTmp && st.tmpAny) { g.save(); g.globalAlpha = 0.22;`, '눌러서 고르기 점 표시');
// 2.0에서 더한 것: 겹친 다리 떼기. 두 다리가 서로(또는 몸에) 겹쳐 한 덩어리로 보이면, 한쪽 다리를 따로 떼어요.
patch("  return made;\n}\n// 그림을 SAM(윤곽 AI)에 한 번 읽혀 두기", `  return made;
}
// 단추로만 불러요(처음 준비할 때 알아서 떼지는 않아요: 치마·긴 옷을 다리로 잘못 뗄 수 있어서). force = 겹쳤는지 따지지 않고 해 봄
async function rgAutoLegs(rig, tk, chars, force) {
  const { W, H } = rig, J = rig.joints, made = []; if (rig.stdOff || !J.aHip || !J.bHip) return made;
  const base = rig.layers.find(l => l.base), A = rgAlpha(base, W, H), sw = Math.hypot(J.aSho.x - J.bSho.x, J.aSho.y - J.bSho.y), hw = Math.hypot(J.aHip.x - J.bHip.x, J.aHip.y - J.bHip.y), th = Math.max(hw * 0.85, sw * 0.3);
  // 뼈를 따라가며 옆으로 잰 폭이 다리 하나보다 훨씬 넓은 곳의 비율 (겹쳐 있으면 넓게 나와요)
  const wide = (a, b, t0) => { let n = 0, k = 0; const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l; for (let t = t0; t <= 1.001; t += 0.125) { const x = a.x + dx * t, y = a.y + dy * t; let w = 0; for (const sg of [1, -1]) for (let d = 0; d < th * 3; d += 2) { const xx = Math.round(x + nx * d * sg), yy = Math.round(y + ny * d * sg); if (xx < 0 || yy < 0 || xx >= W || yy >= H || A[yy * W + xx] < 128) break; w += 2; } n++; if (w > th * 1.7) k++; } return n ? k / n : 0; };
  const cand = [];
  for (const pre of ['a', 'b']) {
    const Hp = pre + 'Hip', Kn = pre + 'Knee', An = pre + 'Ank', To = pre + 'Toe', oth = pre === 'a' ? 'b' : 'a'; if (!rgOn(rig, Kn) || !rgOn(rig, An)) continue;
    const low = wide(J[Kn], J[An], 0.15), up = wide(J[Hp], J[Kn], 0.4); if (!force && low < 0.5) continue;
    cand.push({ pre, oth, Hp, Kn, An, To, low, up });
  }
  cand.sort((p, q) => q.low - p.low);
  for (const c of cand) {
    const whole = c.up > 0.6 || force, path = [...(whole ? [J[c.Hp]] : []), J[c.Kn], J[c.An], ...(rgOn(rig, c.To) ? [J[c.To]] : [])];
    const cv = newCanvas(W, H), g = cv.getContext('2d', { willReadFrequently: true }); g.strokeStyle = '#fff'; g.lineWidth = th * 0.55; g.lineCap = g.lineJoin = 'round'; g.beginPath();
    const p0 = { x: path[0].x + (path[1].x - path[0].x) * 0.2, y: path[0].y + (path[1].y - path[0].y) * 0.2 }; g.moveTo(p0.x, p0.y); for (const p of path.slice(1)) g.lineTo(p.x, p.y); g.stroke();
    const d = g.getImageData(0, 0, W, H).data, M = new Uint8ClampedArray(W * H); let am = 0; for (let i = 0; i < M.length; i++) { M[i] = d[i * 4 + 3] > 128 && A[i] > 128 ? 255 : 0; if (M[i]) am++; }
    if (am < 80) continue;
    tk && tk.set('겹친 다리를 떼어 내는 중…');
    const N = await rgSamRefine(rig, M, tk); if (!N) continue;
    let an = 0, it = 0; for (let i = 0; i < N.length; i++) { if (A[i] < 128) N[i] = 0; if (N[i] > 128) { an++; if (M[i]) it++; } }
    const inN = p => !!p && N[clamp(Math.round(p.y), 0, H - 1) * W + clamp(Math.round(p.x), 0, W - 1)] > 128;
    // 윤곽이 다리 하나를 넘어서면(몸통·반대쪽 다리까지 잡히면) 그만둬요
    if (an > am * 4.5 || it < am * 0.55 || inN(J.waist) || inN(J.spine) || inN(J.chest) || (rgOn(rig, c.oth + 'Knee') && inN(J[c.oth + 'Knee'])) || (rgOn(rig, c.oth + 'Ank') && inN(J[c.oth + 'Ank']))) continue;
    const L = await rgSplit(rig, base, N, rgSideName(rig, c.pre === 'a' ? 'legA' : 'legB') + (whole ? '' : ' 아래쪽'), tk, chars); if (L) { L.auto = true; made.push(L); break; }   // 한쪽을 떼면 다른 쪽은 이미 따로예요
  }
  return made;
}
// 그림을 SAM(윤곽 AI)에 한 번 읽혀 두기`, '겹친 다리 떼기');
// 단단하게: 뼈 사이를 고무판처럼 넓게 잇던 것을 관절 둘레에서만 접히게 좁혀요 (슬라임처럼 출렁이지 않게)
patch("if (sum > 0) for (let k = 0; k < nJ; k++) Wt[c * nJ + k] /= sum; }\n    if (kE >= 0) for (let c = 0; c < nC; c++) if (inC[c]) edgeW[c] = Wt[c * nJ + kE];", `if (sum > 0) for (let k = 0; k < nJ; k++) Wt[c * nJ + k] /= sum; }
    { const sv = rig.anim && rig.anim.auto && rig.anim.auto.stiff, pw = 1 + (sv === undefined ? 70 : sv) / 100 * 5;
      if (pw > 1.01) for (const c of free) { const o = c * nJ, e = kE >= 0 ? Wt[o + kE] : 0; let sum = 0; for (let k = 0; k < nJ; k++) { if (k === kE) continue; const v = Wt[o + k] = Math.pow(Wt[o + k], pw); sum += v; } if (sum > 0) for (let k = 0; k < nJ; k++) if (k !== kE) Wt[o + k] *= (1 - e) / sum; } }
    if (kE >= 0) for (let c = 0; c < nC; c++) if (inC[c]) edgeW[c] = Wt[c * nJ + kE];`, '단단하게 가중치');
patch("auto: { breath: 50, sway: 30, head: 30, bounce: 0, wind: 40, follow: 50, arms: 20, hip: 0, shake: 0, jig: 30,", "auto: { breath: 40, sway: 15, head: 20, bounce: 0, wind: 25, follow: 35, arms: 12, hip: 0, shake: 0, jig: 0, stiff: 70,", '단단하게 기본값');
patch("${rng('살랑임', 'data-rgau=\"wind\"'", "${rng('단단하게', 'data-rgau=\"stiff\"', a.stiff === undefined ? 70 : a.stiff, 0, 100, 1, '클수록 팔다리와 몸이 단단하게 움직이고 관절에서만 접혀요. 작을수록 고무처럼 부드럽게 늘어나요')}${rng('살랑임', 'data-rgau=\"wind\"'", '단단하게 조절');
patch("if (t.dataset.rgau) { A().auto[t.dataset.rgau] = v; dirty(); }", "if (t.dataset.rgau) { A().auto[t.dataset.rgau] = v; if (t.dataset.rgau === 'stiff') for (const c of chars()) c.ver++; dirty(); }", '단단하게 바꾸면 다시 엮기');
patch("  let rig = main; // 지금 고치는 캐릭터", "  let rig = main; // 지금 고치는 캐릭터\n  window.__rigDbg = { get rig() { return rig; }, get main() { return main; }, redraw: () => dirty() };   // 시험에서 들여다보는 곳", '시험용 창구');
patch('<button class="btn sm" data-rga="pick2"', '<button class="btn sm" data-rga="autolegs" title="겹친 다리를 따로 떼어요. 뼈대가 맞춰져 있으면 알아서 찾고, 아니면 다리를 따라 붓으로 한 번 그은 뒤 누르면 윤곽을 맞춰 바로 떼어요">겹친 다리 떼기</button><button class="btn sm" data-rga="pick2"', '겹친 다리 단추');
patch("else if (act === 'pick2') {", "else if (act === 'autolegs') { const M0 = pmMask(); busy('겹친 다리를 떼어 내는 중…', async tk => { const before = shot(); if (M0) { let N = await rgSamRefine(rig, M0, tk); if (N) { const n = M0.length, f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = M0[i] / 255; const bl = dpBox(f, rig.W, rig.H, Math.max(4, Math.round(Math.max(rig.W, rig.H) / 110))); for (let i = 0; i < n; i++) N[i] = bl[i] > 0.97 ? 255 : bl[i] < 0.03 ? 0 : N[i]; } else N = M0; const P = await rgSplit(rig, base(), N, '다리 ' + rig.layers.length, tk, chars()); if (!P) { toast('칠한 곳에 캐릭터가 거의 없어요'); return; } st.undo.push(before); st.redo.length = 0; st.selLayer = P.id; st.pm.getContext('2d').clearRect(0, 0, st.pm.width, st.pm.height); st.pmAny = false; toast(`'${P.name}'를 따로 떼어 냈어요. ③ 움직임 만들기에서 움직여 보세요.`, 4600); return; } const made = await rgAutoLegs(rig, tk, chars(), true); if (!made.length) { toast('뼈대만으로는 떼어 낼 다리를 찾지 못했어요. 떼고 싶은 다리를 따라 붓으로 한 번 그은 뒤 이 단추를 다시 눌러 주세요. 윤곽을 맞춰서 바로 떼어 드려요.', 6500); return; } rig.ver++; st.undo.push(before); st.redo.length = 0; toast(`'${made[0].name}'를 따로 떼어 냈어요. 모자라거나 넘친 곳은 붓으로 고칠 수 있어요.`, 4600); }); return; }\n    else if (act === 'pick2') {", '겹친 다리 처리');
// Training Studio(학습 데이터 만들기): 준비하는 동안 AI가 처음 낸 값을 그대로 적어 둬요 (sh.trace → main.trace).
// 엔진이 하는 일은 하나도 바꾸지 않고 '적어 두기'만 더해요. 보관본(rgStore)은 정해진 칸만 쓰니 크기도 그대로예요
patch("const A0 = rgPolish(await aiMask(c, W, H, tk), px, W, H); stopQ();", "const A0raw = await aiMask(c, W, H, tk), A0 = rgPolish(A0raw, px, W, H); stopQ(); sh.trace = { c, W, H, scale: k, A0raw, A0, boxesRaw: [], kept: [], people: [], autoParts: [], bodyOnly: null, trim: 0 };", '학습 기록: 캐릭터 따내기');
patch("let boxes = await soft(() => rgYolo('person', c, W, H, { x: 0, y: 0, w: W, h: H }, tk), []); stopQ();", "let boxes = await soft(() => rgYolo('person', c, W, H, { x: 0, y: 0, w: W, h: H }, tk), []); stopQ(); sh.trace.boxesRaw = boxes.map(b => ({ ...b }));", '학습 기록: 사람 상자');
patch("  let people = [];\n  if (kept.length >= 2) {", "  sh.trace.kept = kept.map(b => ({ ...b }));\n  let people = [];\n  if (kept.length >= 2) {", '학습 기록: 고른 상자');
patch("chars.push(rgNewChar(sh, tex, sk, eyes, i)); if (fillM) chars[chars.length - 1].layers[0].fillM = fillM;", "chars.push(rgNewChar(sh, tex, sk, eyes, i)); if (fillM) chars[chars.length - 1].layers[0].fillM = fillM;\n    sh.trace.people.push({ cz: i, cid: chars[chars.length - 1].cid, box: { ...P.box }, K: P.K ? P.K.map(p => p.slice()) : null, A: P.A, fillM, eyes: eyes.map(e => ({ ...e })) });", '학습 기록: 사람마다');
patch("for (const L of made) main.autoParts.push((chars.length > 1 ? r.cname + ' ' : '') + L.name); }", "for (const L of made) { main.autoParts.push((chars.length > 1 ? r.cname + ' ' : '') + L.name); sh.trace.autoParts.push({ cid: r.cid, name: L.name, tex: L.tex }); } }", '학습 기록: 자동으로 뗀 부위');
patch("  for (const r of chars) for (const L of r.layers) rgBuildLayer(r, L);\n  return main;", "  for (const r of chars) for (const L of r.layers) rgBuildLayer(r, L);\n  sh.trace.bodyOnly = sh.cutTried == null ? null : sh.cutTried; sh.trace.trim = sh.trim || 0; for (const p of sh.trace.people) { const r = chars.find(q => q.cid === p.cid); p.name = r ? r.cname : ''; }\n  main.trace = sh.trace;\n  return main;", '학습 기록: 끝');

// 2) rig.js가 쓰는 8.x의 작은 계산 함수들을 그대로 가져와요
function pick(file, names) {
  const text = read(file), ast = parse(text, { ecmaVersion: 2023, sourceType: 'script', allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true });
  return names.map(n => { const f = ast.body.find(x => x.type === 'FunctionDeclaration' && x.id.name === n); if (!f) throw new Error(`${file}에 ${n}이 없어요`); return text.slice(f.start, f.end); }).join('\n');
}
const helpers = [pick('cz.js', ['czDeepest', 'czLargest']), pick('depth.js', ['dpBox', 'dpGuided', 'dpNormBlur', 'dpFill']), pick('ai.js', ['aiMask'])].join('\n');

const DEPS = ['$', '$$', 'clamp', 'esc', 'uid', 'newCanvas', 'toast', 'modal', 'closeModal', 'czLoad', 'czCall', 'cz', 'czIsApp', 'czPacksReady', 'czPackState', 'czProgress', 'czErrText', 'idb', 'safeName', 'saveFiles'];
writeFileSync(join(out, 'rig.gen.js'), `// 자동으로 만든 파일이에요. 고치지 마세요 (tools/legacy.mjs가 8.x의 src/rig.js에서 만들어요)
/* eslint-disable */
export function makeRig(deps) {
  const { ${DEPS.join(', ')} } = deps;
${helpers}
${rig}
  return { rgOpen, dpFill, rgPrepare, rgAutoTwo, rgPoseRun, rgYolo, rgSkeleton, rgFindEyes, rgRestore };
}
`);

// 3) 모양: 8.x 화면 꾸밈 중에서 이 창이 쓰는 것만 골라, #modalRoot 안에서만 먹게 해요
const head = read('head.html'), css = [...head.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
const used = new Set(['modal', 'modal-bg', 'wide', 'btn', 'primary', 'sm', 'muted', 'small', 'sub', 'foot', 'czbar', 'seg', 'on', 'chk', 'flex1', 'grid2', 'btnrow', 'sec', 'ic', 'nm', 'row', 'danger', 'ghost', 'num', 'rng']);
for (const m of rig.matchAll(/class(?:Name)?\s*=\s*["'`]([^"'`$<>]+)/g)) m[1].split(/\s+/).forEach(c => c && used.add(c));
const rules = [];
(function walk(text, wrap) {
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i); if (open < 0) break;
    let depth = 1, j = open + 1; while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
    const sel = text.slice(i, open).trim(), body = text.slice(open + 1, j - 1);
    if (sel.startsWith('@media')) walk(body, sel);
    else if (!sel.startsWith('@') && !/^(:root|html|body)\b/.test(sel)) {
      const keep = sel.split(',').map(s => s.trim()).filter(s => {
        const cls = [...s.matchAll(/\.([\w-]+)/g)].map(m => m[1]);
        if (/#(?!modalRoot)/.test(s)) return false;
        return cls.length ? (cls.some(c => c.startsWith('rg')) || cls.every(c => used.has(c))) : /^(button|input|select|textarea|label|h2|h3|p|b|small|kbd|a)\b/.test(s);
      }).map(s => '#modalRoot ' + s);
      if (keep.length) rules.push((wrap ? wrap + '{' : '') + keep.join(',') + '{' + body.trim() + '}' + (wrap ? '}' : ''));
    }
    i = j;
  }
})(css, '');
writeFileSync(join(out, 'rig.gen.css'), '/* 자동으로 만든 파일이에요 (tools/legacy.mjs) */\n' + rules.join('\n') + '\n');

// 4) 영상·움짤 저장 도구(MP4·GIF·WebP)도 8.x 것을 그대로 가져와요
const main = read('main.js'), a0 = main.indexOf('class ByteOut {'), w0 = main.indexOf('async function encodeWebp(');
if (a0 < 0 || w0 < a0) throw new Error('main.js에서 저장 도구를 찾지 못했어요');
let d = 0, e0 = main.indexOf('{', w0); for (let i = e0; i < main.length; i++) { if (main[i] === '{') d++; else if (main[i] === '}' && --d === 0) { e0 = i + 1; break; } }
const encMain = main.slice(a0, e0); parse(encMain, { ecmaVersion: 2023, sourceType: 'script' });
const gif2 = read('gif2.js'), codecs = /const GS_CODECS = .*;/.exec(gif2);
if (!codecs) throw new Error('gif2.js에 GS_CODECS가 없어요');
writeFileSync(join(out, 'enc.gen.js'), `// 자동으로 만든 파일이에요. 고치지 마세요 (tools/legacy.mjs가 8.x의 main.js·gif2.js에서 만들어요)
/* eslint-disable */
export function makeEnc(deps) {
  const { newCanvas, gs, uiSet, Mp4Muxer } = deps;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
${codecs[0]}
${pick('audio.js', ['auEncoderCfg', 'auEncode'])}
${(pick('gif2.js', ['gsMp4Codec', 'encodeMp4']) + '\n' + encMain).replace(/^(\s*)renderFrame\(g,/gm, '$1await renderFrame(g,')}
  return { encodeMp4, encodeGif, encodeWebp };
}
`);

// 5) AI 도구들: 자동 흰칠(찾기·모양 따기), 선화 추출, 깊이 흐림, AI 중간 장면
const czSrc = read('cz.js'), h0 = czSrc.indexOf('const CZ_MODELS = {'), h1 = czSrc.indexOf('/* ---- 일꾼'), c0 = czSrc.indexOf('function czPrep('), c1 = czSrc.indexOf('function czProgress(');
if (h0 < 0 || h1 < h0 || c0 < h1 || c1 < c0) throw new Error('cz.js에서 자동 흰칠 부분을 찾지 못했어요');
// 5-1) 2.0에서만 고치는 것 (8.x 파일은 그대로): 자동 흰칠은 늘 윤곽대로만 칠해요. 도형(타원)으로 대신 칠하는 일은 없어요.
// - 윤곽 모드에서 모양 모델이 이 그림의 가릴 곳을 이미 땄으면, 모양 모델이 아무것도 못 본 찾기 상자는 아주 확실할 때만 칠해요.
// - 찾기 상자의 윤곽을 못 땄으면(예전에는 타원) 그 둘레를 다른 크기·다른 자리로 잘라 다시 보고 윤곽을 따요 (czRetry).
//   그래도 못 따면 그곳은 칠하지 않고 st.retry에 0으로 남겨요 (화면에서 '직접 칠해 주세요'라고 알려요)
let czBody = czSrc.slice(c0, c1);
function czPatch(find, to, what) { if (czBody.split(find).length !== 2) throw new Error(`cz.js에서 '${what}' 자리를 찾지 못했어요`); czBody = czBody.replace(find, () => to); }
czPatch("  const M = seg.slice(), boxes = czDetBoxes(st);", "  const M = seg.slice(), boxes = czDetBoxes(st), segAny = seg.some(v => v), sure = Math.min(0.9, 3 * czThr('deep')), R = st.retry || new Map();", '흰칠 도형 기준');
czPatch("    } else if (sb) czBlit(M, W, H, sb);\n    else czEllipseInto(M, W, H, czGrow(b, 5));", "    } else if (segAny && !(b.s >= sure)) continue;\n    else { const rb = sb || R.get(czBoxKey(b)); if (rb) czBlit(M, W, H, rb); }", '흰칠 도형 없애기');
czPatch("  for (const b of st.extra) { const sb = st.sam.get(czBoxKey(b)); if (sb) czBlit(M, W, H, sb); else czEllipseInto(M, W, H, czGrow(b, 5)); }",
  "  for (const b of st.extra) {\n    let got = false;\n    for (const q of czSegAll(st)) { if (!czWantSeg(q.c) || q.s < 0.1) continue; const cx = q.x + q.w / 2, cy = q.y + q.h / 2; if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) { czBlit(M, W, H, q); got = true; } }\n    if (got || (segAny && !(b.s >= sure))) continue;\n    const rb = st.sam.get(czBoxKey(b)) || R.get(czBoxKey(b)); if (rb) czBlit(M, W, H, rb);\n  }", '다시 확인에서 남은 곳');
czPatch("  if (st.checkSig !== czCheckSig()) return 'check';", "  if (czBare(st).some(b => !(st.retry && st.retry.has(czBoxKey(b))))) return 'retry';\n  if (st.checkSig !== czCheckSig()) return 'check';", '다시 따기 단계');
czPatch("    } else if (step === 'check') {", "    } else if (step === 'retry') { say('크기와 자리를 바꿔 다시 따는 중…'); await czRetry(cv, st, tk);\n    } else if (step === 'check') {", '다시 따기 실행');
czBody += String.raw`
/* ---- 2.0: 윤곽을 못 딴 상자는 다른 크기·다른 자리로 다시 봐요 (도형으로 대신 칠하지 않아요) ---- */
// 윤곽이 아직 없는 상자들: 모양 모델 조각이 거의 안 덮었고(8% 이하) 윤곽 따기도 실패한 찾기 상자 + 다시 확인에서 남은 상자
function czBare(st) {
  const use = czSegUse(st), segAny = use.some(q => q.data.some(v => v)), sure = Math.min(0.9, 3 * czThr('deep')), out = [];
  for (const b of czDetBoxes(st)) { if (czBoxCover(use, b) > 0.08 || (segAny && !(b.s >= sure)) || st.sam.get(czBoxKey(b))) continue; out.push(b); }
  const all = czSegAll(st).filter(q => czWantSeg(q.c) && q.s >= 0.1);
  for (const b of st.extra) { if (all.some(q => { const cx = q.x + q.w / 2, cy = q.y + q.h / 2; return cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h; }) || (segAny && !(b.s >= sure)) || st.sam.get(czBoxKey(b))) continue; out.push(b); }
  return out;
}
// 못 딴 곳 (다시 봐도 윤곽이 없어서 칠하지 않은 상자들)
const czMissed = st => czBare(st).filter(b => !(st.retry && st.retry.get(czBoxKey(b))));
function czRetry(cv, st, tk) {
  const R = st.retry || (st.retry = new Map());
  const job = cz.samQ.then(async () => { for (const b of czBare(st)) { const k = czBoxKey(b); if (!R.has(k)) R.set(k, (await czRetryBox(cv, b, tk)) || 0); } });
  cz.samQ = job.catch(() => { }); return job;
}
// 그림의 한 부분(r)을 1024 크기로 윤곽 모델에 읽혀요 → 그 부분의 자리와 배율
async function czSamAt(cv, r) {
  await czLoad('samE'); await czLoad('samD');
  const W = cv.width, H = cv.height, rx = Math.floor(r[0]), ry = Math.floor(r[1]), rw = Math.max(1, Math.min(W - rx, Math.round(r[2]))), rh = Math.max(1, Math.min(H - ry, Math.round(r[3])));
  const s = 1024 / Math.max(rw, rh), tw = Math.max(1, Math.round(rw * s)), th = Math.max(1, Math.round(rh * s));
  const c = newCanvas(tw, th), gc = c.getContext('2d', { willReadFrequently: true });
  gc.imageSmoothingQuality = 'high'; gc.drawImage(cv, rx, ry, rw, rh, 0, 0, tw, th);
  const px = gc.getImageData(0, 0, tw, th).data, x = new Float32Array(tw * th * 3);
  for (let i = 0, j = 0, n = tw * th; i < n; i++, j += 4) { x[i * 3] = px[j]; x[i * 3 + 1] = px[j + 1]; x[i * 3 + 2] = px[j + 2]; }
  cz.samEnc = ''; await czCall({ t: 'run2', key: 'samE', feeds: { input_image: { data: x, dims: [th, tw, 3] } }, keep: ['image_embeddings'], outs: [] }, [x.buffer]);
  return { rx, ry, rw, rh, s };
}
async function czSamAsk(c, hb) { // hb: 힌트 상자 (그림 좌표)
  const x0 = (hb.x - c.rx) * c.s, y0 = (hb.y - c.ry) * c.s, x1 = (hb.x + hb.w - c.rx) * c.s, y1 = (hb.y + hb.h - c.ry) * c.s;
  const r = await czCall({ t: 'run2', key: 'samD', outs: ['masks'], feeds: {
    image_embeddings: { ref: 'image_embeddings' },
    point_coords: { data: new Float32Array([x0, y0, x1, y1]), dims: [1, 2, 2] }, point_labels: { data: new Float32Array([2, 3]), dims: [1, 2] },
    mask_input: { data: new Float32Array(256 * 256), dims: [1, 1, 256, 256] }, has_mask_input: { data: new Float32Array([0]), dims: [1] },
    orig_im_size: { data: new Float32Array([c.rh, c.rw]), dims: [2] } } });
  return { m: r.out.masks.data, nm: r.out.masks.dims[1] || 1 };
}
// 느슨하게 고르기: 후보 모양 중 상자 안을 가장 많이 덮은 것 하나를 상자(15% 넓힘) 안쪽만 잘라 써요. 상자를 통째로 채우거나 거의 못 덮은 후보는 빼요
function czMaskLoose(m, mw, mh, b, nm) {
  const e = 0.15, x0 = Math.max(0, Math.floor(b.x - b.w * e)), y0 = Math.max(0, Math.floor(b.y - b.h * e)), x1 = Math.min(mw, Math.ceil(b.x + b.w * (1 + e))), y1 = Math.min(mh, Math.ceil(b.y + b.h * (1 + e)));
  const w = x1 - x0, h = y1 - y0; if (w < 3 || h < 3) return null;
  const bx0 = Math.max(0, Math.floor(b.x)), by0 = Math.max(0, Math.floor(b.y)), bx1 = Math.min(mw, Math.ceil(b.x + b.w)), by1 = Math.min(mh, Math.ceil(b.y + b.h)), ba = Math.max(1, (bx1 - bx0) * (by1 - by0)), plane = mw * mh;
  let best = -1, bc = 0;
  for (let k = 0; k < nm; k++) {
    const off = k * plane; let inn = 0, cov = 0;
    for (let y = y0; y < y1; y++) { const o = off + y * mw; for (let x = x0; x < x1; x++) if (m[o + x] > 0) { inn++; if (x >= bx0 && x < bx1 && y >= by0 && y < by1) cov++; } }
    if (cov < ba * 0.05 || cov > ba * 0.92 || inn > w * h * 0.9) continue;
    if (cov > bc) { bc = cov; best = k; }
  }
  if (best < 0) return null;
  const bin = new Uint8Array(w * h), off = best * plane;
  for (let y = 0; y < h; y++) { const o = off + (y + y0) * mw + x0; for (let x = 0; x < w; x++) if (m[o + x] > 0) bin[y * w + x] = 1; }
  return { x: x0, y: y0, w, h, data: bin };
}
// 상자 하나를 차례로 다시 봐요: ① 더 가까이(해상도 ↑) ② 더 넓게 ③ 자리를 옮겨서 ④ 힌트 상자를 넓혀서 윤곽 모델로,
// ⑤ 모양 모델로 더 가까이·더 넓게. 제대로 딴 첫 결과를 쓰고, 끝까지 없으면 느슨하게 고른 윤곽, 그것도 없으면 null (칠하지 않음)
async function czRetryBox(cv, b, tk) {
  const W = cv.width, H = cv.height, L = Math.max(b.w, b.h), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const crop = (f, dx, dy) => { const side = Math.max(160, L * f), rw = Math.min(W, side), rh = Math.min(H, side); return [clamp(cx - rw / 2 + dx * side, 0, W - rw), clamp(cy - rh / 2 + dy * side, 0, H - rh), rw, rh]; };
  let loose = null;
  for (const [f, dx, dy, gw] of [[1.6, 0, 0, 1], [3.2, 0, 0, 1], [2.2, 0.18, 0.18, 1], [2.2, -0.18, -0.18, 1], [2, 0, 0, 1.25]]) {
    if (tk && tk.stop) throw new Error('stop');
    const c = await czSamAt(cv, crop(f, dx, dy)), hb = { x: cx - b.w * gw / 2, y: cy - b.h * gw / 2, w: b.w * gw, h: b.h * gw };
    const r = await czSamAsk(c, hb), lb = { x: b.x - c.rx, y: b.y - c.ry, w: b.w, h: b.h };
    const u = czMaskUnion(r.m, c.rw, c.rh, lb, r.nm);
    if (u) { u.x += c.rx; u.y += c.ry; return u; }
    if (!loose) { const l = czMaskLoose(r.m, c.rw, c.rh, lb, r.nm); if (l) { l.x += c.rx; l.y += c.ry; loose = l; } }
  }
  const ex = 0.1, X0 = b.x - b.w * ex, X1 = b.x + b.w * (1 + ex), Y0 = b.y - b.h * ex, Y1 = b.y + b.h * (1 + ex);
  const bx = Math.max(0, Math.floor(X0)), by = Math.max(0, Math.floor(Y0)), bw = Math.min(W, Math.ceil(X1)) - bx, bh = Math.min(H, Math.ceil(Y1)) - by;
  for (const [f, size] of [[1.15, 640], [2.6, 640], [1.15, 1024]]) {
    if (tk && tk.stop) throw new Error('stop');
    if (bw < 3 || bh < 3) break;
    const t = crop(f, 0, 0).map(Math.round), res = await czSegDetect(cv, 'segN', tk, [t], size), bin = new Uint8Array(bw * bh); let n = 0;
    for (const q of res) {
      const qx = q.x + q.w / 2, qy = q.y + q.h / 2; if (!czWantSeg(q.c) || qx < X0 || qx > X1 || qy < Y0 || qy > Y1) continue;
      for (let y = 0; y < q.h; y++) { const yy = y + q.y - by; if (yy < 0 || yy >= bh) continue; for (let x = 0; x < q.w; x++) { const xx = x + q.x - bx; if (xx >= 0 && xx < bw && q.data[y * q.w + x] && !bin[yy * bw + xx]) { bin[yy * bw + xx] = 1; n++; } } }
    }
    if (n >= 0.05 * b.w * b.h) return { x: bx, y: by, w: bw, h: bh, data: bin };
  }
  return loose;
}
`;
const czHead0 = czSrc.slice(h0, h1).replace(/\(\(\) => \{ try \{ return JSON\.parse\(localStorage\.getItem\('cutCzCfg'\)[^\n]*/, '{});');
if (!czHead0.includes("const czContour = () => czCfg.shape !== 'ellipse';")) throw new Error('cz.js에서 모양 설정 자리를 찾지 못했어요');
const czHead = czHead0.replace("const czContour = () => czCfg.shape !== 'ellipse';", 'const czContour = () => true;   // 2.0은 늘 윤곽대로');
writeFileSync(join(out, 'ai2.gen.js'), `// 자동으로 만든 파일이에요. 고치지 마세요 (tools/legacy.mjs가 8.x의 cz.js·ai.js·depth.js·gif2.js에서 만들어요)
/* eslint-disable */
export function makeAi2(deps) {
  const { newCanvas, clamp, czLoad, czCall, cz, aiLine, czPackState, aiMask } = deps;
  const dpCache = new Map();
${czHead}
${czBody}
${pick('cz.js', ['czDrawShapes'])}
${pick('ai.js', ['aiPixels', 'aiLineArt'])}
${pick('depth.js', ['dpRaw', 'dpBox', 'dpGuided', 'dpGray', 'dpDepth', 'dpSubject', 'dpOtsu', 'dpNormBlur', 'dpDof', 'dpFill', 'dpExtend', 'dpPrepare', 'dpFrame'])}
${pick('gif2.js', ['riPlane', 'riRun'])}
  return { czCfg, CZ_MODELS, czNewState, czAnalyze, czComposeMask, czMissed, czDilate, aiLineArt, dpDepth, dpSubject, dpOtsu, dpDof, dpPrepare, dpFrame, riRun };
}
`);
// 6) 움짤 연출: 움직임 97가지(Animate.css), 장면 넘김 196가지(gl-transitions), 입자·화면 효과, 카메라 화면
{
  const an = read('anim.js'), e2 = read('edit2.js'), cut = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`연출 코드에서 '${a}' 부분을 찾지 못했어요`); return t.slice(i, j); };
  const tm0 = e2.indexOf('const TMPL_KINDS'), tm1 = e2.indexOf('function drawTmplEl('); if (tm0 < 0 || tm1 < tm0) throw new Error('edit2.js에서 카메라 화면 부분을 찾지 못했어요');
  writeFileSync(join(out, 'fx.gen.js'), `// 자동으로 만든 파일이에요. 고치지 마세요 (tools/legacy.mjs가 8.x의 anim.js·presets.js·edit2.js에서 만들어요)
/* eslint-disable */
export function makeFx(deps) {
  const { newCanvas, clamp, uid, gsTotal, gs } = deps;
  const DEG = Math.PI / 180, bezC = new Map(), hash1 = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
  const fontCss = () => '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif', doc = { defaults: { text: { font: '' } } };
  let fxCopyC = null, fxNoiseC = null;
${read('presets.js')}
${e2.slice(tm0, tm1)}
${cut(an, 'function bezier(', 'const TX_IN')}
${cut(an, 'const EMOJIS', 'const FX_KINDS').split('\n')[0]}
${cut(an, 'const FX_KINDS', 'const FX_PRESETS')}
${cut(an, 'function fxCopy(', 'function gsRenderExtras(')}
${cut(an, 'const GLT_KO', 'function gltPickRandom(')}
  return { EMOJIS, ANIM_CSS, AN_KO, AN_ALL, AN_LOOP, AN_IN, AN_OUT, animAt, animApply, FX_KINDS, FXK, FX_DEF, fxParticles, fxScreen, GL_TRANS, GLT_KO, GLT_TOP, gltRender, glt: () => glt };
}
`);
}
console.log(`캐릭터 움직이기 묶음: 코드 ${(rig.length / 1024).toFixed(0)} KB, 꾸밈 규칙 ${rules.length}개`);
