import { defineStages } from '../../lib/stageView';
import { SHORE_TUNING } from './tuning';

const SMOOTH = { land: { canvas: 0 } };
const PEOPLE = ['walker'];

/** 렌더링 단계 보기 (`?content=tropical-shore&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(SHORE_TUNING, {
  coords: { defines: ['VIEW_COORDS'], tune: { land: { hill: 0 } }, hide: ['palms', ...PEOPLE] },
  normal: { defines: ['VIEW_NORMAL'], hide: ['palms', ...PEOPLE] },
  base: { defines: ['VIEW_BASE'], tune: SMOOTH, hide: ['palms', ...PEOPLE] },
  waves: { defines: ['VIEW_WAVES'], tune: SMOOTH, hide: ['palms', ...PEOPLE] },
  foam: { defines: ['VIEW_FOAM'], hide: ['palms', ...PEOPLE] },
  painted: { tune: SMOOTH, hide: ['palms', ...PEOPLE] },
  ribbons: { defines: ['VIEW_RIBBON'], tune: SMOOTH },
  palms: { tune: SMOOTH },
  final: {},
});
