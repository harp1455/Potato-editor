// 위쪽 줄 맞추기 (검수 76): 작업실 묶음은 작업실을 바꿔도 창 한가운데에, 오른쪽 끝의 설정 단추는 늘 창 안에.
// 글씨가 크거나 창이 좁아 자리가 모자라면 덜 중요한 것부터 하나씩 줄여요 (단계는 쌓여요, 꾸밈 규칙은 pote.css의 .top[data-fit~="n"]):
//   1 '명령 찾기'의 키 안내(Ctrl K)  2 작업 이름 칸을 좁게  3 작업 이름 숨기기 (파일 메뉴의 작업 목록은 그대로)
//   4 위쪽 줄 글씨만 한 단계 작게 + 사이 조금 좁게  5 위쪽 줄 글씨는 보통 + 더 좁게 (4·5는 창 폭 1100·960 아래의 규칙과 같아요)
//   6 '명령 찾기' 글자 숨기기 (돋보기만, 읽어 주는 이름은 남아요)  7 사이를 가장 좁게
// 글꼴 너비는 컴퓨터마다 달라서 창 폭으로 정하지 않고, 실제로 놓아 본 자리를 재서 가장 적게 줄인 단계를 골라요.
export const FIT_MAX = 7;

export function topFit(top) {
  const sw = top.querySelector('.room-switch'), root = document.documentElement;
  let key = '', raf = 0;
  const set = n => { const v = Array.from({ length: n }, (_, i) => i + 1).join(' '); if (v) top.dataset.fit = v; else delete top.dataset.fit; };
  // 이 단계로 됐는지: 넘치지 않고, 단추가 모두 창 안에, 묶음이 한가운데, '명령 찾기' 글자가 보이면 잘리지 않게
  const good = () => {
    const t = top.getBoundingClientRect(), s = sw.getBoundingClientRect(), cs = getComputedStyle(top);
    if (top.scrollWidth > top.clientWidth + 0.5) return false;
    for (const b of top.querySelectorAll('button')) { if (!b.offsetParent) continue; const r = b.getBoundingClientRect(); if (r.width && (r.right > t.right + 0.5 || r.left < t.left - 0.5)) return false; }
    const mid = (t.left + parseFloat(cs.paddingLeft) + t.right - parseFloat(cs.paddingRight)) / 2;   // 설치판은 오른쪽 끝에 창 단추가 붙어서 양쪽 여백이 달라요
    if (Math.abs(s.left + s.width / 2 - mid) > 1.5) return false;
    const lab = top.querySelector('.pal-chip > .grow');
    return !(lab && lab.offsetParent && getComputedStyle(lab).position !== 'absolute' && lab.scrollWidth > lab.clientWidth + 0.5);
  };
  // 고른 작업실 바탕(.sw-pill)도 새 자리로 (사이를 좁히면 작업실 단추 폭이 바뀌어요)
  const pill = () => { const p = sw.querySelector('.sw-pill'), on = sw.querySelector('.switch-item.on'); if (!p || !on) return; p.style.width = on.offsetWidth + 'px'; p.style.transform = `translateX(${on.offsetLeft}px)`; };
  function fit(force) {
    if (!top.isConnected) return;
    const k = [innerWidth, root.dataset.fs, top.textContent, [...top.querySelectorAll('[hidden]')].length].join('|');
    if (!force && k === key) return;
    key = k; const was = top.dataset.fit || '';
    let n = 0; for (; n < FIT_MAX; n++) { set(n); if (good()) break; }
    if (n === FIT_MAX) set(FIT_MAX);
    if ((top.dataset.fit || '') !== was || force) pill();
  }
  addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => fit()); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fit(true));
  return fit;
}
