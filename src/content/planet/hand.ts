import { intersectMeshes, type Mesh } from '../../lib/scene';
import type { Vec3 } from '../../lib/math/math';
import { Ray } from '../../lib/math/ray';
import spec from './hand.json';

/**
 * 행성을 밑에서 집은 점토 손 (docs/content/planet/hand.md). 손가락 끝이 닿는 자리는 `hand.json` 하나에 있고,
 * 모델을 굽는 `tools/blender/planetHand.py`와 이 파일이 함께 읽는다. GPU와 DOM에 의존하지 않는다.
 */

/** 손 모델을 행성 축(+Y) 둘레로 돌린 각 (라디안). 처음 카메라가 엄지와 검지 사이를 본다 */
export const HAND_YAW = (spec.yaw * Math.PI) / 180;

/** 손가락 끝이 누르는 땅 한 곳 */
export interface FingerSpot {
  readonly direction: Vec3;
  /** 손가락이 덮는 반지름 (라디안) */
  readonly reach: number;
}

/** 손가락 끝이 누르는 자리들: 나무·집·배가 비켜 간다 */
export const FINGER_SPOTS: readonly FingerSpot[] = Object.values(spec.fingers).map(({ azimuth, latitude, radius }) => {
  const a = ((azimuth + spec.yaw) * Math.PI) / 180;
  const l = (latitude * Math.PI) / 180;
  return { direction: [Math.sin(a) * Math.cos(l), Math.sin(l), Math.cos(a) * Math.cos(l)], reach: radius };
});

/** 구름이 떠다니는 위도 (도): 손가락 끝보다 위에서만 돈다 */
export const CLOUDS_OVER_HAND: readonly [number, number] = [24, 62];

/** 표면 방향이 손가락 끝에서 `margin`(라디안) 안인지 */
export function underFinger(direction: Vec3, margin = 0): boolean {
  return FINGER_SPOTS.some(({ direction: d, reach }) => d[0] * direction[0] + d[1] * direction[1] + d[2] * direction[2] > Math.cos(reach + margin));
}

/** `origin`에서 `direction`으로 본 시선을 손이 `distance`보다 앞에서 가리는지 */
export function handInFront(origin: Vec3, direction: Vec3, meshes: Iterable<Mesh>, distance: number): boolean {
  return (intersectMeshes(new Ray(origin, direction), meshes)?.distance ?? Infinity) < distance;
}

/** 카메라 구도 */
const FAR_LOOK = -0.5;
const CLOSE = 2.4;
const WIDE = 5.6;

/** 카메라가 보는 높이: 멀리서는 손까지 들어오게 행성 가운데보다 아래를, 다가가면 행성 가운데를 본다 */
export function lookHeight(distance: number): number {
  const t = Math.min(1, Math.max(0, (distance - CLOSE) / (WIDE - CLOSE)));
  return FAR_LOOK * t * t * (3 - 2 * t);
}

/** 너비가 높이보다 좁은 화면에서는 가로로 정사각 화면만큼 보이게 세로 시야각(도)을 넓힌다. 가로 화면은 그대로다 */
export function fitFov(fovDegrees: number, aspect: number): number {
  if (!(aspect > 0) || aspect >= 1) return fovDegrees;
  return (Math.atan(Math.tan((fovDegrees * Math.PI) / 360) / aspect) * 360) / Math.PI;
}
