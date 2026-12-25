// 설정 칸 보기·비우기 (검수 55): 설정을 적는 브라우저의 작은 저장 칸(localStorage)이 꽉 찼을 때, 무엇이 얼마나 차지하는지 보고
// 다시 만들 수 있는 기록이나 이 프로그램 것이 아닌 칸을 비워요. 비우면 못 적었던 설정을 바로 다시 적어요
import { h } from './dom.js';
import { dialog, toast, confirmBox } from './overlay.js';
import { settings } from '../core/settings.js';
import { NS } from '../core/brand.js';
import { jo } from '../core/josa.js';

// [이름 규칙, 보이는 이름, 비워도 되는지(다시 만들 수 있는 기록), 비울 때 알릴 말]
const KNOWN = [
  [k => k === NS + '.settings', '설정', false],
  [k => k === NS + '.codes' || k.startsWith(NS + '.codes.'), '이미지 코드 표', false],
  [k => k === NS + '.errlog', '오류 기록', true, '오류 기록이 비워져요.'],
  [k => k === NS + '.usage' || k === NS + '.usageOld', 'API 사용 기록', true, 'API 사용 기록과 쓴 금액 합계가 비워져요.'],
  [k => k === NS + '.costCal', 'API 금액 맞추기 기록', true, '금액 어림을 맞추던 기록이 비워져요. 쓰다 보면 다시 쌓여요.'],
  [k => k === NS + 'VsJobs', '영상 자막 번역 이어 하기 기록', true, '하다 만 자막 번역을 이어 하는 기록이 비워져요.'],
  [k => k.startsWith(NS), '포테 스튜디오의 다른 기록', false],
];
const FULL = 5 * 1048576;   // 브라우저가 칸이 꽉 찼다고 보는 크기 (크롬은 글자 수로 5MB쯤)
const mbOf = n => (n / 1048576).toFixed(n < 1048576 ? 2 : 1) + 'MB';   // 브라우저가 한도를 세는 것처럼 글자 수로 세요 (한도 5MB와 같은 단위)
function rows() {
  const out = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k == null) continue; const n = k.length + (localStorage.getItem(k) || '').length, K = KNOWN.find(x => x[0](k)); out.push({ k, n, name: K ? K[1] : '이 프로그램 것이 아닌 칸', can: K ? K[2] : true, warn: K ? K[3] : '같은 브라우저에서 연 다른 HTML 파일이나 예전 판(감자 편집기)이 남긴 것일 수 있어요. 지우면 그쪽의 설정·기록이 사라져요.', mine: !!K }); } } catch (_) { /* 못 읽어요 */ }
  return out.sort((a, b) => b.n - a.n);
}
export function openStoreView() {
  const list = h('div.packs'), sum = h('p.set-note', { role: 'status' });
  const draw = () => {
    const R = rows(), total = R.reduce((a, r) => a + r.n, 0), other = R.filter(r => !r.mine);
    sum.textContent = `설정 칸 5MB 가운데 ${mbOf(total)}(${Math.min(100, Math.round(total / FULL * 100))}%)를 쓰고 있어요. 꽉 차는 크기는 브라우저마다 조금 달라요.` + (settings.failed() ? ' 지금은 꽉 차서 설정을 적지 못하고 있어요. 대신 다른 저장 공간에 한 벌 적어 두었어요.' : ' 지금은 설정을 잘 적고 있어요.');
    const group = other.length ? [{ k: '', n: other.reduce((a, r) => a + r.n, 0), name: `이 프로그램 것이 아닌 칸 ${other.length}개`, can: true, warn: other[0].warn, keys: other.map(r => r.k) }] : [];
    list.replaceChildren(...[...R.filter(r => r.mine), ...group].sort((a, b) => b.n - a.n).slice(0, 14).map(r => h('div.pack', null, h('div', null, h('b', null, r.name), h('small', null, mbOf(r.n))),
      r.can ? h('button.btn.small', { onclick: async () => { if (!await confirmBox(`${r.name} 비우기`, `${r.name}(${mbOf(r.n)})${jo(r.name, '을/를')} 비울까요? ${r.warn || ''} 되돌릴 수 없어요.`, '비우기', true)) return; for (const k of r.keys || [r.k]) try { localStorage.removeItem(k); } catch (_) { /* 그대로 */ } await settings.flush(); toast(settings.failed() ? '비웠지만 아직 설정을 적을 자리가 모자라요. 다른 칸도 비워 주세요.' : '비웠어요. 못 적었던 설정도 제자리에 다시 적었어요.', settings.failed() ? 'err' : ''); draw(); } }, '비우기') : null)));
  };
  draw();
  dialog({ title: '설정 칸 보기', wide: true, body: h('div', null, h('p.dlg-text', null, '설정은 브라우저의 작은 저장 칸에 적어요. 작업·그림은 다른 큰 저장 공간에 있어서 여기를 비워도 지워지지 않아요.'), sum, list), buttons: [{ label: '닫기', primary: true }] });
}
