import { defineStages } from '../../lib/stageView';
import { FLOW_FIELD_TUNING } from './tuning';

/** 저절로 넘어가지 않고 한 모양에 머문다 */
const HOLD = { holdSeconds: 0 };
const RAW = { flow: { ...HOLD, freedom: 0 }, post: { chain: ['hdrCamera' as const] } };

/** 렌더링 단계 보기 (`?content=flow-field&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(FLOW_FIELD_TUNING, {
  arrows: { tune: { ...RAW, flow: { ...RAW.flow, count: 1000 }, streak: { brightness: 0 }, arrows: { visible: true, perAxis: 21, size: 0.8, opacity: 1 } } },
  advect: { defines: ['VIEW_SPEED'], tune: RAW },
  open: { defines: ['VIEW_OPEN'], tune: RAW },
  visible: { defines: ['VIEW_VISIBLE'], tune: RAW },
  lit: { tune: RAW },
  loose: { tune: { flow: HOLD, post: { chain: ['hdrCamera'] } } },
  final: { tune: { flow: HOLD } },
  tornado: { tune: { flow: HOLD } },
  bunny: { tune: { flow: HOLD } },
  face: { tune: { flow: HOLD } },
  attractor: { tune: { flow: HOLD } },
});

/** 단계 그림이 보여 주는 모양 (`FIELD_SHAPES`의 이름) */
export const stageShape = (stage: string): string => (['tornado', 'bunny', 'face', 'attractor'].includes(stage) ? stage : 'teapot');
