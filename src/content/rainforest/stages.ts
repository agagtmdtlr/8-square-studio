import { defineStages } from '../../lib/stageView';
import { FOREST_TUNING } from './tuning';

const MIRROR = ['* mirror', 'water'];
/** 날씨를 얹기 전 */
const DRY = { weather: { rain: 0, mist: 0 } };
/** 물 건너 뒤쪽의 숲 */
const FAR = 'far *';
const CLEAR = { forest: { haze: 0 }, ...DRY };
const GREENS = ['leaves', 'vines', 'fronds'];

/** 렌더링 단계 보기 (`?content=rainforest&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(FOREST_TUNING, {
  wood: { defines: ['VIEW_FLAT'], tune: CLEAR, hide: [FAR, ...MIRROR, ...GREENS, 'cores'] },
  cores: { defines: ['VIEW_FLAT'], tune: CLEAR, hide: [FAR, ...MIRROR, ...GREENS] },
  cards: { defines: ['VIEW_FLAT', 'VIEW_CARD'], tune: CLEAR, hide: [FAR, ...MIRROR, 'vines', 'fronds'] },
  leaves: { defines: ['VIEW_FLAT'], tune: CLEAR, hide: [FAR, ...MIRROR] },
  sun: { defines: ['VIEW_SUN'], tune: CLEAR, hide: [FAR, ...MIRROR, 'sky'] },
  sky: { defines: ['VIEW_SKY'], tune: CLEAR, hide: [FAR, ...MIRROR, 'sky'] },
  lit: { tune: CLEAR, hide: [FAR, ...MIRROR] },
  haze: { tune: DRY, hide: MIRROR },
  mirror: { tune: DRY, hide: ['water'] },
  final: { tune: DRY },
  weather: {},
});
