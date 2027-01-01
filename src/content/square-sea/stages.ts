import { defineStages } from '../../lib/stageView';
import { SEA_TUNING } from './tuning';

/** 렌더링 단계 보기 (`?content=square-sea&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(SEA_TUNING, {
  particles: { defines: ['VIEW_NORMAL'], tune: { motion: { smoothing: 0.35 } } },
  surface: { defines: ['VIEW_NORMAL'] },
  refraction: { tune: { water: { depthTint: 0, cloudiness: 0, caustics: 0 }, environment: { softbox: 0 } } },
  color: { tune: { water: { caustics: 0 }, environment: { softbox: 0 } } },
  caustics: { tune: { environment: { softbox: 0 } } },
  final: {},
});
