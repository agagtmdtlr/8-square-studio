import { defineStages } from '../../lib/stageView';
import type { HandPress } from './objects/hand';
import { HOLO_TUNING } from './tuning';

const RAW = { post: { chain: [] } };

/** 렌더링 단계 보기 (`?content=holo&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(HOLO_TUNING, {
  /** 구기기 전의 천 (`stagePress`가 손을 대지 않는다) */
  flat: { defines: ['VIEW_SHAPE'], tune: RAW },
  shape: { defines: ['VIEW_SHAPE'], tune: RAW },
  normal: { defines: ['VIEW_NORMAL'], tune: RAW },
  film: { defines: ['VIEW_FILM'], tune: RAW },
  reflect: { defines: ['VIEW_REFLECT'], tune: RAW },
  lit: { defines: ['VIEW_LIT'], tune: RAW },
  sparkle: { tune: RAW },
  flare: { tune: { post: { chain: ['lensFlare'] } } },
  final: {},
});

/** 단계 그림에서 천을 구기는 손: 일곱 번 끌고 뗀다 (시작 자리 → 끝 자리, 월드 x·z) */
const DRAGS = [
  [-1.1, -0.9, -0.1, -0.2],
  [1.1, -0.9, 0.15, -0.25],
  [0.9, 0.7, 0.1, 0],
  [-0.9, 0.6, -0.15, -0.05],
  [0, -1.2, 0, -0.3],
  [0.9, -0.2, 0.15, -0.1],
  [-0.9, -0.2, -0.1, -0.15],
] as const;
const DRAG_SECONDS = 0.6;

/** 장면 시각 `time`(초)에 손이 누르는 자리. 다 구겼으면 `null` */
export function stagePress(stage: string, time: number): HandPress | null {
  const drag = DRAGS[Math.floor(time / DRAG_SECONDS)];
  if (stage === 'flat' || !drag) return null;
  const t = Math.min(1, ((time / DRAG_SECONDS) % 1) * 1.25);
  if (t >= 1) return null;
  return { mode: 'crumple', x: drag[0] + (drag[2] - drag[0]) * t, z: drag[1] + (drag[3] - drag[1]) * t };
}
