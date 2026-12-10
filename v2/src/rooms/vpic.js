// 영상 작업실의 그림 쪽 더하기를 한데 묶어요: 장면 색 보정(vcolor), 서서히 바뀌는 빠르기(vspeed), 섞는 법·가리기·영상 위에 영상(vtrack).
// video.js는 여기서만 가져다 쓰고, 처음에 vpicInit으로 재생 상태·그리기 같은 것을 한 번 넘겨줘요.
import { colorInit, adjLoad } from './vcolor.js';
import { speedInit } from './vspeed.js';
import { trackInit, overPrep } from './vtrack.js';
export * from './vcolor.js';
export * from './vspeed.js';
export * from './vtrack.js';
// ctx = { V(재생 상태), grabbing(), draw(), inRoom(), seqOf(), total(s), picTargets() }
export function vpicInit(ctx) { colorInit(ctx); speedInit(ctx); trackInit(ctx); }
// 내보낼 때 한 장을 그리기 전에: 얹은 영상을 그 시각에 맞추고, 장면이 쓰는 필터 파일을 올려 둬요
export const picPrep = (s, t) => Promise.all([overPrep(s, t), adjLoad(s)]);
