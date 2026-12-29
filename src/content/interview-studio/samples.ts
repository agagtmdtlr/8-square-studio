import type { Vec3 } from '../../lib/math/math';
import type { LampEdit } from './bench';
import { GELS, type GelName, MOODS, PAPERS, type PaperName } from './color';
import { COMBOS } from './combos';
import type { Backdrop } from './layout';
import { type LampName, LIGHT_MODES, type ModeName } from './lighting';
import { type SetName, SETS } from './sets';
import { type Shot, type ShotName, SHOTS } from './shots';

/**
 * 견본 (docs/content/interviewStudio.md "견본"): 만드는 동안 찍어 견주던 화면들을 그대로 다시 부르는 프리셋.
 * 배경, 조명, 카메라, 색에 손본 값까지 한 벌로 든다. GPU와 DOM을 모른다.
 */
export interface Look {
  readonly title: string;
  /** `SETS`, `LIGHT_MODES`, `SHOTS`, `PAPERS`의 번호 */
  readonly set: number;
  readonly light: number;
  readonly camera: number;
  readonly paper: number;
  /** `GELS`의 번호. -1이면 젤이 없다 */
  readonly gel: number;
  /** 손으로 옮긴 것 */
  readonly lamps?: Partial<Record<LampName, LampEdit>>;
  readonly backdrop?: Partial<Backdrop>;
  readonly shot?: Partial<Shot>;
}

interface Choice {
  readonly set?: SetName;
  readonly light?: ModeName;
  readonly camera?: ShotName;
  readonly paper?: PaperName;
  readonly gel?: GelName;
}
const look = (title: string, { set = 'paper', light = 'classic', camera = 'quarter', paper = 'stone', gel }: Choice, moved: Partial<Look> = {}): Look => ({
  title,
  set: SETS.findIndex((s) => s.key === set), light: LIGHT_MODES.findIndex((m) => m.key === light), camera: SHOTS.findIndex((s) => s.key === camera),
  paper: PAPERS.indexOf(paper), gel: GELS.findIndex((g) => g.key === gel), ...moved,
});

export interface SampleGroup {
  readonly title: string;
  readonly looks: readonly Look[];
}

export const SAMPLE_GROUPS: readonly SampleGroup[] = [
  { title: '추천 조합', looks: COMBOS.map(({ title, set, light, camera }) => ({ title, set, light, camera, paper: 0, gel: -1 })) },
  { title: '조명', looks: LIGHT_MODES.map((m) => look(m.title, { light: m.key })) },
  { title: '온몸과 조명', looks: LIGHT_MODES.map((m) => look(m.title, { light: m.key, camera: 'full' })) },
  { title: '색 무드', looks: MOODS.map((m) => look(m.title, { paper: m.paper, gel: m.gel })) },
  {
    title: '배경 색만',
    looks: [look('세이지', { paper: 'sage' }), look('청록', { paper: 'teal' }), look('연분홍', { paper: 'blush' }), look('자두', { paper: 'plum' })],
  },
  {
    title: '조명 색만',
    looks: [look('호박', { gel: 'amber' }), look('보라', { gel: 'violet' }), look('파랑', { gel: 'blue' }), look('분홍과 파랑', { gel: 'neon' })],
  },
  { title: '배경', looks: [...SETS.map((s) => look(s.title, { set: s.key })), look('넓게 본 빈 스튜디오', { set: 'bare', camera: 'wide' })] },
  {
    title: '배경에 색 입히기',
    looks: [look('숲빛 서재', { set: 'study', camera: 'shoulder', paper: 'forest', gel: 'green' }), look('봄날 창가', { set: 'window', paper: 'blush', gel: 'pastel' })],
  },
  {
    title: '직접 옮긴 것',
    looks: [
      look('주광을 반대편으로', { light: 'rembrandt' }, { lamps: { key: { angle: 60 } } }),
      look('배경을 당기고 돌리기', { light: 'rembrandt', camera: 'full' }, { backdrop: { z: 0.85, turn: 6 } }),
      look('카메라를 옆으로', {}, { shot: { angle: 83, distance: 2.6 } }),
    ],
  },
];

/** 차례대로 늘어놓은 견본 (`?sample=1`부터) */
export const SAMPLES: readonly Look[] = SAMPLE_GROUPS.flatMap((g) => g.looks);

/** 다음 견본. 고른 것이 없으면 처음 것 (거꾸로면 끝 것) */
export const nextSample = (index: number, step = 1): number => (index < 0 ? (step > 0 ? 0 : SAMPLES.length - 1) : (index + step + SAMPLES.length) % SAMPLES.length);

/** 스튜디오에 지금 놓인 것. 손본 값은 같은 것인지로 견준다 (바꾸면 늘 새 것이 된다) */
export interface Placed {
  readonly set: number;
  readonly light: number;
  readonly camera: number;
  readonly paper: number;
  readonly gel: number;
  readonly props: boolean;
  readonly lamps: unknown;
  readonly backdrop: Backdrop;
  readonly wall: Vec3 | null;
  readonly shot: Shot | null;
}

/** 견본을 놓은 뒤로 아무것도 바꾸지 않았다 */
export const untouched = (a: Placed, b: Placed): boolean => (Object.keys(a) as (keyof Placed)[]).every((key) => a[key] === b[key]);
