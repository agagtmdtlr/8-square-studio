import { defineStages } from '../../lib/stageView';
import { POND_TUNING } from './tuning';

const STREAKS = 'rain streaks';
/** 값을 그대로 보여 주는 단계에는 비 오는 날의 색을 입히지 않는다 */
const PLAIN = { mood: { strength: 0 } };

/** 렌더링 단계 보기 (`?content=ripple-pond&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(POND_TUNING, {
  rain: { only: [STREAKS], tune: PLAIN },
  plain: { tune: PLAIN },
  height: { defines: ['VIEW_HEIGHT'], tune: PLAIN },
  normal: { defines: ['VIEW_NORMAL'], tune: PLAIN, hide: [STREAKS] },
  still: { defines: ['VIEW_BELOW'], tune: { rain: { strength: 0 } }, hide: [STREAKS] },
  below: { defines: ['VIEW_BELOW'], hide: [STREAKS] },
  above: { defines: ['VIEW_ABOVE'], hide: [STREAKS] },
  fresnel: { defines: ['VIEW_FRESNEL'], tune: PLAIN, hide: [STREAKS] },
  mixed: { defines: ['VIEW_MIXED'], hide: [STREAKS] },
  final: {},
});
