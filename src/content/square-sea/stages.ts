import { defineStages } from '../../lib/stageView';
import { SEA_TUNING } from './tuning';

/** 시뮬레이션 보기: 물 대신 버퍼에 든 값을 어두운 배경에 그린다 (`graphics/gpu/simView.ts`) */
const SIM = { hide: ['sea'], tune: { environment: { skyLow: [0.008, 0.012, 0.02] } } };

/** 렌더링 단계 보기 (`?content=square-sea&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(SEA_TUNING, {
  'sim-particles': SIM,
  'sim-mass': SIM,
  'sim-pressure': SIM,
  'sim-velocity': SIM,
  'sim-spin': SIM,
  'sim-counts': SIM,
  'sim-density': SIM,
  particles: { defines: ['VIEW_NORMAL'], tune: { motion: { smoothing: 0.35 } } },
  surface: { defines: ['VIEW_NORMAL'] },
  refraction: { tune: { water: { depthTint: 0, cloudiness: 0, caustics: 0 }, environment: { softbox: 0 } } },
  color: { tune: { water: { caustics: 0 }, environment: { softbox: 0 } } },
  caustics: { tune: { environment: { softbox: 0 } } },
  final: {},
});
