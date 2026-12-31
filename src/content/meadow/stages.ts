import { defineStages } from '../../lib/stageView';
import { MEADOW_TUNING } from './tuning';

/** 후처리 없이, HUD와 테이프도 끈다 */
const RAW = { post: { chain: [] }, tape: { enabled: false }, camcorder: { opacity: 0 } };
const CLEAR = ['VIEW_CLEAR'];
const WEATHER = ['meadow-rain', 'meadow-lightning'];
const STILL = { windCalm: 0, windPeak: 0 };
const GALE = { windCalm: 1, windPeak: 1 };
const LAND = ['meadow-sky', 'meadow-ground'];
const GRASS = [...LAND, 'meadow-grass-*'];

/** 렌더링 단계 보기 (`?content=meadow&stage=<이름>`, docs/content/tech.md). 때와 보는 쪽은 `STAGE_PLAY` */
export const STAGES = defineStages(MEADOW_TUNING, {
  land: { tune: RAW, defines: ['VIEW_NORMAL'], only: ['meadow-ground'] },
  ground: { tune: RAW, defines: CLEAR, only: LAND },
  rings: { tune: RAW, defines: ['VIEW_RING', ...CLEAR], only: GRASS },
  grass: { tune: RAW, defines: CLEAR, only: GRASS },
  calm: { tune: { ...RAW, environment: STILL }, defines: CLEAR, only: GRASS },
  'gust-view': { tune: { ...RAW, environment: GALE }, defines: ['VIEW_GUST', ...CLEAR], only: GRASS },
  windy: { tune: { ...RAW, environment: GALE }, defines: CLEAR, only: GRASS },
  clear: { tune: RAW, defines: CLEAR, hide: WEATHER },
  air: { tune: RAW, hide: WEATHER },
  /** 비치지 않고 안개에도 잠기지 않는 몸 */
  body: { tune: { ...RAW, giant: { fade: [2, 3], clarity: 1 } }, hide: WEATHER },
  giant: { tune: RAW, hide: WEATHER },
  /** 번개가 치기 직전과 친 순간 (`STAGE_PLAY`의 때만 다르다) */
  dark: { tune: RAW },
  rain: { tune: RAW },
  flash: { tune: RAW },
  lens: { tune: { tape: { enabled: false }, camcorder: { opacity: 0 }, post: { chain: ['lensDistortion', 'wetLens'] } } },
  tape: { tune: { post: { chain: ['lensDistortion', 'wetLens'] } } },
  final: {},
});

/** 단계 그림의 때(초)와 보는 쪽 (도): 오른쪽, 위 */
export interface StagePlay {
  readonly at: number;
  readonly yaw: number;
  readonly pitch: number;
  /** 세로 시야각 (도). 당겨 볼 때 */
  readonly fov?: number;
}

const GIANT: StagePlay = { at: 7, yaw: 9.5, pitch: 10 };
const FIELD: StagePlay = { at: 7, yaw: 9.5, pitch: -8 };
const LEGS: StagePlay = { at: 7, yaw: 8, pitch: 17, fov: 38 };

export const STAGE_PLAY: Readonly<Record<string, StagePlay>> = {
  land: GIANT, ground: GIANT,
  dark: { at: 23.85, yaw: 5, pitch: 14 }, flash: { at: 23.92, yaw: 5, pitch: 14 },
  body: LEGS, giant: LEGS,
  rings: FIELD, grass: FIELD, calm: FIELD, 'gust-view': FIELD, windy: FIELD,
};
export const STAGE_START = GIANT;
