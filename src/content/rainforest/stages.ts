import { defineStages } from '../../lib/stageView';
import { FOREST_TUNING } from './tuning';

const MIRROR = ['* mirror', 'water'];
const CLEAR = { forest: { haze: 0 } };
const GREENS = ['leaves', 'vines', 'fronds'];

/** 렌더링 단계 보기 (`?content=rainforest&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(FOREST_TUNING, {
  wood: { defines: ['VIEW_FLAT'], tune: CLEAR, hide: [...MIRROR, ...GREENS, 'cores'] },
  cores: { defines: ['VIEW_FLAT'], tune: CLEAR, hide: [...MIRROR, ...GREENS] },
  cards: { defines: ['VIEW_FLAT', 'VIEW_CARD'], tune: CLEAR, hide: [...MIRROR, 'vines', 'fronds'] },
  leaves: { defines: ['VIEW_FLAT'], tune: CLEAR, hide: MIRROR },
  sun: { defines: ['VIEW_SUN'], tune: CLEAR, hide: [...MIRROR, 'sky'] },
  sky: { defines: ['VIEW_SKY'], tune: CLEAR, hide: [...MIRROR, 'sky'] },
  lit: { tune: CLEAR, hide: MIRROR },
  haze: { hide: MIRROR },
  mirror: { hide: ['water'] },
  final: {},
});
