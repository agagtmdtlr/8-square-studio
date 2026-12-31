import type { SetName } from './sets';

/**
 * 스튜디오 파일(리소스 `interview-studio/*`)과 씬의 약속 (docs/content/interviewStudio.md "스튜디오 파일"): 파일에는 모양과 이 이름만 있고, 재질은 씬이 이름으로 입힌다.
 * 점토와 창밖의 색은 여기서 바꾸면 바로 보인다. 배경 소품의 색은 꼭짓점에 칠해 구워 두었다 (`tools/interview-studio/setPieces.ts`). 이름을 바꾸면 다시 구워야 한다.
 */

/** 점토 색 (sRGB 16진). `painted`는 꼭짓점에 칠한 색을 그대로 낸다 */
export const CLAYS = { skin: 0xe6b48f, sweater: 0xc98b3c, trousers: 0x4a5568, hair: 0x3a2a24, mouth: 0x9c4a3c, shoe: 0x6b3f2a, stool: 0x8c5a3c, note: 0xf3e9d2, kraft: 0xb98a5b, gear: 0x35322f, steel: 0x8d8880, painted: 0xffffff } as const;

/** 창밖의 색 넷 (sRGB): 스스로 빛나는 재질이라 색마다 따로 그린다 */
export const VIEW_COLORS = { sky: 0xdcebee, cloud: 0xffffff, far: 0xa9c79a, near: 0x7fa674 } as const;
export type ViewLayer = keyof typeof VIEW_COLORS;

export type ClayName = keyof typeof CLAYS;
/** 기본 파일에서 점토가 아닌 재질. `lamp face`와 `camera body`는 등과 카메라마다 다르다 */
export type BaseMaterial = 'floor' | 'wall' | 'lens' | 'paper' | 'lamp face' | 'camera body';
export type SetMaterial = 'plaster' | 'brick' | 'cloth' | 'shade' | 'curtain' | `outside ${ViewLayer}`;
export type StudioMaterial = ClayName | BaseMaterial | SetMaterial;

/** 기본 파일의 무리: 움직이는 마디마다 하나. 등의 갓은 폭 1로 빚었고 다리는 높이 1이다 */
export const BASE_GROUPS = ['room', 'backdrop', 'interviewer', 'key lamp', 'lamp', 'lamp pole', 'lamp foot', 'camera head', 'camera legs'] as const;
export type BaseGroup = (typeof BASE_GROUPS)[number];
/** 배경 파일의 무리 (없는 것도 있다) */
export const SET_GROUPS = ['walls', 'props', 'gear'] as const;
export type SetGroup = (typeof SET_GROUPS)[number];

/** 파일로 받는 배경. 종이 롤은 기본 파일에 있다 */
export type FiledSet = Exclude<SetName, 'paper'>;
