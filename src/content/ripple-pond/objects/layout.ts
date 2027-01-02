/** 안뜰의 치수 (월드 미터, 물 높이 y = 0). 모델·물 셰이더·비·카메라가 함께 읽는다 (docs/content/ripplePond.md "안뜰"). GPU와 DOM에 의존하지 않는다 */

import { type Bough, BOUGHS, underBoughs } from './boughs';

/** 못의 물이 차지하는 네모 */
export const POOL = { minX: -5, maxX: 5, minZ: -9, maxZ: 4 } as const;
/** 못을 두르는 돌 테두리의 폭과 물 위 높이 */
export const CURB = { width: 0.45, height: 0.12 } as const;
/** 담의 안쪽 면과 높이 */
export const WALL = { minX: -8, maxX: 8, minZ: -12, maxZ: 7, height: 3.6 } as const;
/** 튜닝의 빗줄기 수는 못 위의 몫이라, 안뜰 전체에는 넓이만큼 더 뿌린다 */
export const YARD_SHARE = ((WALL.maxX - WALL.minX) * (WALL.maxZ - WALL.minZ)) / ((POOL.maxX - POOL.minX) * (POOL.maxZ - POOL.minZ));
/** 화단: 담에서 이만큼 나오고 흙이 이 높이까지 찬다 */
export const BED = { depth: 1.65, soil: 0.3, rim: 0.37 } as const;
/** 화단의 네모들 (흙이 차는 안쪽): 뒤와 양옆, 앞쪽은 오른쪽 구석만 */
export const BEDS = [
  { minX: WALL.minX, maxX: WALL.maxX, minZ: WALL.minZ, maxZ: WALL.minZ + BED.depth },
  { minX: WALL.minX, maxX: WALL.minX + BED.depth, minZ: WALL.minZ + BED.depth + 0.4, maxZ: 3.9 },
  { minX: WALL.maxX - BED.depth, maxX: WALL.maxX, minZ: WALL.minZ + BED.depth + 0.4, maxZ: 2.2 },
  { minX: 5.4, maxX: WALL.maxX, minZ: 4.9, maxZ: WALL.maxZ },
] as const;
/** 석등의 불이 있는 자리 */
export const LAMP = [-5.95, 0.98, 4.9] as const;

/** 구름 뒤의 해가 있는 쪽 (단위 벡터). 재질과 잎 사이 그늘이 함께 쓴다 */
export const KEY = [0.47, 0.76, 0.45] as const;

export interface TreeSpot {
  readonly x: number;
  readonly z: number;
  /** 머리 가운데 높이와 머리의 가로·세로 반지름 */
  readonly crown: number;
  readonly radius: number;
  readonly tall: number;
  /** 손으로 잡은 줄기와 가지. 없으면 곧게 서서 둥근 머리를 인 나무다 */
  readonly boughs?: readonly Bough[];
  /** 그 가지에 다는 잎: 늘어진 버들잎, 옆으로 누운 층, 성긴 뭉치 */
  readonly leaf?: 'willow' | 'layer' | 'loose';
  /** 머리가 밑동에서 벗어난 거리 (x, z) */
  readonly lean?: readonly [number, number];
}

/** 나무 자리. 일곱 그루가 저마다 다르게 자랐다. 어느 쪽을 봐도 한두 그루가 들고, 시작 시점의 물에는 뒤쪽 가운데 오른편 나무가 비친다 */
export const TREES: readonly TreeSpot[] = [
  { x: 1.5, z: -11.0, crown: 3.3, radius: 1.9, tall: 1.5, boughs: BOUGHS.winding, leaf: 'layer', lean: [-0.3, 0.8] },
  { x: -4.6, z: -11.1, crown: 3.8, radius: 1.3, tall: 1.6, boughs: BOUGHS.clump, leaf: 'loose', lean: [0, 0.5] },
  { x: 6.9, z: -8.2, crown: 4.9, radius: 2.0, tall: 1.9 },
  { x: -7.1, z: -4.6, crown: 3.2, radius: 1.95, tall: 1.2, boughs: BOUGHS.left, leaf: 'willow', lean: [3.2, 0.7] },
  { x: 7.1, z: -0.6, crown: 3.7, radius: 1.6, tall: 1.3, boughs: BOUGHS.elbow, leaf: 'loose', lean: [-2.1, -0.7] },
  { x: -7.1, z: 2.6, crown: 3.9, radius: 1.7, tall: 1.3, boughs: BOUGHS.forked, leaf: 'loose', lean: [0.7, -0.2] },
  { x: 6.7, z: 5.5, crown: 4.6, radius: 1.15, tall: 2.3 },
];

/** 카메라가 다니는 상자: 못 위. 물과 바닥 아래로 내려가지 않고 담과 나뭇잎 속으로 들어가지 않는다. 물 위로 누운 줄기 밑에서는 천장이 낮아진다 (`underBoughs`) */
export const CAMERA_BOX = { min: [-4.4, 0.45, -8.3], max: [4.4, 3.2, 4.6] } as const;

/** 카메라 자리를 상자 안으로 되돌린다 */
export function insideCourtyard(p: readonly [number, number, number]): [number, number, number] {
  const [x, y, z] = [0, 1, 2].map((i) => Math.min(CAMERA_BOX.max[i], Math.max(CAMERA_BOX.min[i], p[i])));
  return [x, Math.min(y, underBoughs(x, z, CAMERA_BOX.max[1])), z];
}
