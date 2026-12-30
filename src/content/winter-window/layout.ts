import type { Vec3 } from '../../lib/math/math';

/**
 * 겨울 유리 방의 자리 표 (월드, 미터). 방은 모서리가 바깥을 향한 삼각 평면이다: 유리 두 면이 `CORNER`에서 45°로 만나 카메라 쪽으로 벌어진다.
 * 위쪽은 +Y, 안쪽은 +Z. 거리는 방 밖(z < CORNER[2])에 있다.
 */
export const CORNER: Vec3 = [0, 0, -6];
/** 유리 한 면의 길이와 방의 높이 */
export const GLASS_LENGTH = 9;
export const ROOM_HEIGHT = 3.3;
/** 바깥 길바닥 높이 (방 바닥보다 조금 낮다) */
export const STREET_Y = -0.12;

/** 시작 카메라: 모서리가 화면 왼쪽 3분의 1쯤에 오도록 오른쪽으로 돌려 선다 */
export const START_EYE: Vec3 = [0, 1.5, 0];
export const START_YAW = -0.245;
export const START_PITCH = -0.13;

/** 노트북을 쓰는 남자: 의자 자리(바닥 위)와 책상 자리. 둘 다 −Z(유리)를 본다 */
export const MAN_SPOT: Vec3 = [0.75, 0, -2.85];
export const DESK_SPOT: Vec3 = [0.75, 0, -3.72];
export const DESK_HEIGHT = 0.74;

/** 화분 하나: 자리(x, z), 종류, 키(미터), 화분 크기, 씨앗 */
export interface PlantSpot {
  readonly at: readonly [number, number];
  readonly kind: 'broad' | 'bush' | 'tree' | 'sprig';
  readonly height: number;
  readonly pot: number;
  readonly seed: number;
  readonly potStyle: 'clay' | 'stone' | 'dark';
}

export const PLANTS: readonly PlantSpot[] = [
  // 오른쪽 큰 나무와 곁의 작은 것들
  { at: [3.0, -2.55], kind: 'tree', height: 2.5, pot: 0.34, seed: 11, potStyle: 'clay' },
  { at: [2.35, -3.2], kind: 'broad', height: 0.95, pot: 0.2, seed: 12, potStyle: 'dark' },
  { at: [3.55, -1.6], kind: 'bush', height: 0.8, pot: 0.22, seed: 13, potStyle: 'stone' },
  { at: [1.95, -2.2], kind: 'sprig', height: 0.5, pot: 0.13, seed: 14, potStyle: 'clay' },
  // 왼쪽 무리
  { at: [-1.55, -3.35], kind: 'broad', height: 1.35, pot: 0.27, seed: 21, potStyle: 'stone' },
  { at: [-2.35, -3.0], kind: 'bush', height: 1.0, pot: 0.24, seed: 22, potStyle: 'clay' },
  { at: [-0.8, -3.9], kind: 'bush', height: 0.7, pot: 0.2, seed: 23, potStyle: 'dark' },
  { at: [-1.05, -2.5], kind: 'sprig', height: 0.45, pot: 0.12, seed: 24, potStyle: 'clay' },
  { at: [-3.0, -2.2], kind: 'broad', height: 1.1, pot: 0.22, seed: 25, potStyle: 'clay' },
  { at: [-0.3, -4.7], kind: 'sprig', height: 0.55, pot: 0.14, seed: 26, potStyle: 'stone' },
  { at: [-1.75, -4.25], kind: 'sprig', height: 0.4, pot: 0.11, seed: 27, potStyle: 'dark' },
  { at: [1.6, -4.7], kind: 'bush', height: 0.6, pot: 0.18, seed: 28, potStyle: 'stone' },
];
