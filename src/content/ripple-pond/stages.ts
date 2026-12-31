import { defineStages } from '../../lib/stageView';
import { POND_TUNING } from './tuning';

const STREAKS = 'rain streaks';

/** 렌더링 단계 보기 (`?content=ripple-pond&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(POND_TUNING, {
  rain: { only: [STREAKS] },
  height: { defines: ['VIEW_HEIGHT'] },
  normal: { defines: ['VIEW_NORMAL'], hide: [STREAKS] },
  still: { defines: ['VIEW_BELOW'], tune: { rain: { strength: 0 } }, hide: [STREAKS] },
  below: { defines: ['VIEW_BELOW'], hide: [STREAKS] },
  above: { defines: ['VIEW_ABOVE'], hide: [STREAKS] },
  fresnel: { defines: ['VIEW_FRESNEL'], hide: [STREAKS] },
  mixed: { defines: ['VIEW_MIXED'], hide: [STREAKS] },
  final: {},
});
