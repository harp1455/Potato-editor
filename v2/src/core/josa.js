// 이름 뒤 토씨(을/를, 이/가, 은/는, 과/와, 으로/로 …)를 끝소리 받침에 맞게 골라요.
// 한글은 글자의 받침으로, 숫자는 읽는 소리로(1 일, 2 이, 3 삼, 10 십, 100 백), 영어는 읽는 소리를 어림해서(PNG 피엔지, zip 집, model 모델) 봐요.
// 끝의 따옴표·괄호·점은 건너뛰어요 ('고른 곳 2'를, '그림 3장'을, 'a.onnx'를). 끝에 붙은 괄호 풀이는 그 앞 낱말로 봐요 ('관절 점 찾기 (133점)'를)

// 숫자 끝자리를 읽을 때 받침: 0 영 · 1 일(ㄹ) · 3 삼 · 6 육 · 7 칠(ㄹ) · 8 팔(ㄹ)은 받침, 2 이 · 4 사 · 5 오 · 9 구는 받침 없음
const DIGIT = [1, 2, 0, 1, 0, 0, 1, 2, 2, 0];
// 따로 읽는 영어 글자 이름에 받침이 있는 것: L 엘(ㄹ) · M 엠 · N 엔 · R 알(ㄹ)
const LETTER = { l: 2, m: 1, n: 1, r: 2 };
// 자주 나오는 영어 낱말·확장자의 읽는 소리 (글자마다 읽지 않는 것)
const WORD = { zip: 1, jpeg: 1, json: 1, mp3: 1, gemini: 0, webp: 0, png: 0, jpg: 0, gif: 0, onnx: 0, psd: 0, mp4: 0, srt: 0, ass: 0, txt: 0, csv: 0, pt: 0, r2: 0, nai: 0, ai: 0, api: 0, key: 0, file: 2, model: 2, mask: 0, layer: 0, sam: 1, lama: 0 };

// 끝소리: 0 = 받침 없음, 1 = 받침, 2 = ㄹ 받침 ('으로/로'는 ㄹ 받침이면 '로')
export function coda(word) {
  let s = String(word == null ? '' : word).replace(/[\s'"‘’“”\]}>」』.…,!?·:;~-]+$/u, '');
  const bare = s.replace(/\s*\([^()]*\)$/, ''); if (bare && bare !== s) s = bare.replace(/[\s'"‘’“”\]}>」』.…,!?·:;~-]+$/u, '');   // 'a (b)' → 'a'
  s = s.replace(/[)]+$/, '');
  const ch = s.slice(-1); if (!ch) return 0;
  const c = ch.charCodeAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) { const j = (c - 0xac00) % 28; return j === 0 ? 0 : j === 8 ? 2 : 1; }
  if (c >= 0x3131 && c <= 0x314e) return 1;   // 자음만 쓴 글자 (ㅋ, ㅎ)
  if (/\d/.test(ch)) {
    const n = s.match(/\d+$/)[0], z = n.length - n.replace(/0+$/, '').length;
    if (z && z < n.length) return 1;   // 10 십 · 100 백 · 1000 천 · 10000 만: 모두 받침
    return DIGIT[+ch];
  }
  const w = (s.match(/[a-z\d]+$/i) || [''])[0].toLowerCase();
  if (!w) return 0;
  if (w in WORD) return WORD[w];
  const run = (s.match(/[a-z]+$/i) || [''])[0];
  if (run.length === 1 || (run === run.toUpperCase() && run.length <= 3)) return LETTER[run.slice(-1).toLowerCase()] || 0;   // 글자마다 읽는 줄임말 (PNG 피엔지, NAI 엔에이아이). BANG처럼 긴 것은 낱말로 읽어요
  if (/ng$|[mn]$/i.test(run)) return 1;
  if (/(l|ll|le)$/i.test(run) && !/[^aeiou]le$/i.test(run)) return 2;   // model 모델 · file 파일 (apple 애플은 받침 없음)
  if (/[aeiou](k|ck|t|p|b)$/i.test(run)) return 1;   // book 북 · cat 캣 · top 탑 · web 웹
  return 0;
}
// 받침이 있으면 앞의 것, 없으면 뒤의 것: jo('그림 3장', '을/를') → '을', jo('고른 곳 2', '을/를') → '를', jo('폴더', '으로/로') → '로'
export function jo(word, pair) {
  const [a, b] = String(pair).split('/'), k = coda(word);
  if (a === '으로') return k === 1 ? a : b;   // ㄹ 받침 뒤에는 '로' (파일로, 서울로)
  return k ? a : b;
}
// 이름과 토씨를 붙여서: withJo('고른 곳 2', '을/를') → '고른 곳 2를'
export const withJo = (word, pair) => String(word) + jo(word, pair);
