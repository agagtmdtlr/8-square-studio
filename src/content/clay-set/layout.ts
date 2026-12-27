import type { Vec3 } from '../../lib/math/math';

/** 점토 촬영장의 자리 (docs/content/claySet.md). 세트 바닥 윗면이 y = 0, 앞이 +Z, 단위는 청년의 1미터 */

/** 책상 윗면 높이 */
export const DESK_Y = -0.16;
export const WALL_Z = -1.12;
export const SET = { width: 3.3, height: 2.35 } as const;
export const WINDOW = { x: -0.72, y: 1.5, width: 0.95, height: 0.95 } as const;
/** 의자 밑 가운데 */
export const YOUTH_SPOT: Vec3 = [0, 0.03, 0.1];
/** 세트를 찍는 작은 카메라: 누르면 스톱모션으로 바뀐다 */
export const FILM_CAMERA = { position: [1.95, DESK_Y, 1.3] as Vec3, height: 0.62 } as const;

type Box = readonly [min: Vec3, max: Vec3];
/** 누르는 상자: 뼈로 움직이는 메시는 광선으로 고를 수 없어 앉은 몸을 어림한다 */
export const YOUTH_BOX: Box = [[-0.32, 0, -0.15], [0.32, 1.42, 0.62]];
export const FILM_CAMERA_BOX: Box = [
  [FILM_CAMERA.position[0] - 0.25, DESK_Y, FILM_CAMERA.position[2] - 0.25],
  [FILM_CAMERA.position[0] + 0.25, DESK_Y + FILM_CAMERA.height + 0.15, FILM_CAMERA.position[2] + 0.25],
];
