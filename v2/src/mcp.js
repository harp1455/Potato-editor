import { makeLink, RequestError } from './mcpLink.ts';
import { state, canvasOf, commit, held, history } from './core/store.js';
import { ADJ_LOOKS, flatten, putAdj } from './rooms/image.js';
import { addScenes, addTextOver, applyPre, exportFrames, MOVES, seqOf, TPRE } from './rooms/video.js';

const check = (ok, reason = '요청 값이나 선택 대상이 잘못됐어요. 현재 작업을 다시 확인하세요.') => {
  if (!ok) throw new RequestError(reason);
};
const page = (list, a, fn) => ({ total: list.length, items: list.slice(a.offset, a.offset + a.limit).map(fn) });
const summary = ({ id, name, w, h }) => ({ id, name: name?.slice(0, 180), w, h });
const colors = ['bright', 'contrast', 'sat', 'temp', 'exposure'];
const range = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;
const duration = (s) => s.scenes.reduce((sum, x) => sum + x.dur, 0);
const names = (list) => list.map(([name]) => name);
const small = (o) => Math.min(1, 1024 / Math.max(o.w, o.h));
const edits = (a) => JSON.stringify(a, null, 2);

export const mcpPanel = makeLink(
  'pote',
  47831,
  '현재 작업의 이름, 보관함 목록, 레이어와 영상 정보를 공유합니다.',
  async (key, a, ask) => {
    const p = state.project,
      c = canvasOf(),
      s = seqOf(),
      revision = history.items[history.at];
    function unchanged() {
      check(
        !held() && p === state.project && c === canvasOf() && s === seqOf() && revision === history.items[history.at],
        '작업이 변경됐거나 다른 처리가 진행 중이에요. 다시 확인하세요.'
      );
    }
    async function allow(text, action) {
      unchanged();
      await ask('작업 · ' + p.name + '\n' + text, action);
      unchanged();
    }
    if (key === 'get_project')
      return {
        data: {
          id: p.id,
          name: p.name,
          saved: state.saved,
          assets: p.media.filter((m) => !m.hidden).length,
          activeCanvas: c?.id ?? null,
          canvases: page(p.canvases, a, summary),
          video: s && { ...summary(s), seconds: duration(s), fps: s.fps },
          adjustments: names(ADJ_LOOKS),
          typography: names(TPRE)
        }
      };
    if (key === 'list_assets')
      return {
        data: page(
          p.media.filter((m) => !m.hidden),
          a,
          (m) => ({ ...summary(m), type: m.type || 'image' })
        )
      };
    if (key === 'get_canvas') {
      check(c, '그림판을 먼저 열어 주세요.');
      return {
        data: {
          ...summary(c),
          adjustment: Object.fromEntries(colors.map((k) => [k, c.adj?.[k] ?? 0])),
          layers: page(c.layers, a, ({ id, name, x, y, locked, visible, opacity, mediaId }) => ({
            id,
            name,
            x,
            y,
            locked: !!locked,
            visible,
            opacity,
            mediaId
          }))
        }
      };
    }
    if (key === 'timeline') {
      check(s, '아직 영상이 없어요. 보관함에서 그림을 장면으로 넣어 주세요.');
      let start = 0;
      return {
        data: {
          ...summary(s),
          fps: s.fps,
          seconds: duration(s),
          scenes: page(
            s.scenes.map((x) => {
              const info = {
                id: x.id,
                start,
                duration: x.dur,
                mediaId: x.mediaId,
                move: x.move || 'none',
                amount: x.moveAmt,
                keys: x.keys?.length || 0
              };
              start += x.dur;
              return info;
            }),
            a,
            (x) => x
          ),
          texts: page(
            (s.overs || []).filter((o) => o.text),
            a,
            (o) => ({ id: o.id, text: o.text.slice(0, 300), start: o.t0, duration: o.dur })
          )
        }
      };
    }
    if (key === 'add_scenes') {
      check(
        p.id === a.projectId &&
          range(a.seconds, 0.1, 120) &&
          Array.isArray(a.mediaIds) &&
          range(a.mediaIds.length, 1, 50)
      );
      const media = a.mediaIds.map((id) =>
        p.media.find((m) => m.id === id && !m.hidden && !['video', 'audio'].includes(m.type))
      );
      check(
        media.every((m) => m && m.w && m.h),
        '보관함의 정지 그림만 장면으로 넣을 수 있어요.'
      );
      await allow(
        '영상 끝에 장면 ' + media.length + '개 추가 · 각 ' + a.seconds + '초\n' + media.map((m) => m.name).join('\n')
      );
      return { data: { added: addScenes(a.mediaIds, a.seconds, 'MCP 장면 추가'), sequenceId: seqOf().id } };
    }
    if (['preview', 'adjust', 'edit_layer'].includes(key)) {
      check(c && c.id === a.canvasId);
      if (key === 'preview') {
        await allow('그림판 합성본을 AI에 전송 · ' + c.name, '이미지 전송');
        const cv = await flatten(c, null, small(c));
        unchanged();
        return { image: cv.toDataURL('image/jpeg', 0.88) };
      }
      if (key === 'adjust') {
        const preset = ADJ_LOOKS.find(([name]) => name === a.preset);
        check(a.preset === undefined || preset, '목록에 없는 색 보정 프리셋이에요.');
        const patch = Object.fromEntries(colors.filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));
        check((preset || Object.keys(patch).length) && Object.values(patch).every((v) => range(v, -100, 100)));
        await allow(
          '그림판 색 보정 · ' + c.name + (preset ? '\n기존 보정을 교체 · ' + preset[0] : '') + '\n' + edits(patch)
        );
        putAdj(c, { ...(preset ? preset[1] : c.adj), ...patch });
        commit('MCP 그림판 보정');
      } else {
        const l = c.layers.find((x) => x.id === a.layerId);
        check(l && !l.locked, '레이어를 찾지 못했거나 잠겨 있어요.');
        const patch = {};
        for (const k of ['x', 'y', 'opacity', 'visible'])
          if (a[k] !== undefined) {
            check(
              k === 'visible'
                ? typeof a[k] === 'boolean'
                : k === 'opacity'
                  ? range(a[k], 0, 1)
                  : !l.adjLayer && range(a[k], -50000, 50000)
            );
            patch[k] = a[k];
          }
        check(Object.keys(patch).length);
        await allow('레이어 편집 · ' + c.name + ' / ' + (l.name || l.id) + '\n' + edits(patch));
        check(!l.locked && c.layers.includes(l));
        Object.assign(l, patch);
        commit('MCP 레이어 편집');
      }
      return { data: { applied: true, canvasId: c.id } };
    }
    check(s && a.sequenceId === s.id);
    if (key === 'frame') {
      check(range(a.seconds, 0, duration(s)) && a.seconds < duration(s));
      await allow('영상 프레임을 AI에 전송 · ' + s.name + ' / ' + a.seconds + '초', '이미지 전송');
      const cv = document.createElement('canvas'),
        k = small(s);
      cv.width = Math.max(1, Math.round(s.w * k));
      cv.height = Math.max(1, Math.round(s.h * k));
      const [frame] = await exportFrames([a.seconds], cv.width, cv.height);
      unchanged();
      cv.getContext('2d').putImageData(frame, 0, 0);
      return { image: cv.toDataURL('image/jpeg', 0.88) };
    }
    if (key === 'camera') {
      const scene = s.scenes.find((x) => x.id === a.sceneId);
      const move = MOVES.find(([k]) => k === (a.move === 'none' ? '' : a.move));
      check(scene && move && range(a.amount, 1, 60));
      await allow(
        '영상 ' + (s.scenes.indexOf(scene) + 1) + '번 장면 · ' + move[1] + (move[0] ? ' ' + a.amount + '%' : '')
      );
      if (move[0]) {
        scene.move = move[0];
        scene.moveAmt = a.amount;
      } else delete scene.move;
      commit('MCP 화면 움직임');
      return { data: { applied: true, sceneId: scene.id } };
    }
    if (key === 'add_text') {
      const preset = TPRE.find(([name]) => name === a.preset);
      check(!a.preset || preset, '글자 프리셋 이름을 확인하세요.');
      check(
        typeof a.text === 'string' &&
          range(a.text.trim().length, 1, 300) &&
          range(a.start, 0, duration(s)) &&
          range(a.duration, 0.1, 120) &&
          a.start + a.duration <= duration(s) + 1e-6 &&
          range(a.x, 0, 100) &&
          range(a.y, 0, 100) &&
          range(a.size, 1, 50)
      );
      await allow('영상에 글자 추가\n' + edits(a));
      const item = addTextOver(
        { text: a.text, t0: a.start, dur: a.duration, x: a.x, y: a.y, fs: a.size },
        'MCP 글자 얹기',
        preset ? (o) => applyPre(o, preset[1]) : undefined
      );
      check(item);
      return { data: { added: item.id } };
    }
    throw new RequestError('지원하지 않는 요청이에요.');
  }
);
