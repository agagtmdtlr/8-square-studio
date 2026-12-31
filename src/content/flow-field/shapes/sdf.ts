/**
 * 부호 있는 거리장(SDF): 표면까지의 거리를 내는 함수. 안쪽이 음수다. 모양(주전자·토끼·얼굴)을 메시 파일 없이 식으로 빚는 데 쓴다.
 * 격자에 굽는 동안 수십만 번 불리므로 배열을 만들지 않고 수로만 셈한다.
 */
export type Sdf = (x: number, y: number, z: number) => number;

/** `Math.hypot`은 넘침까지 살펴 몇 배 느리다 */
const length = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);

const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);

/** 두 모양을 이음매 없이 붙인다. `k`는 둥글게 이어지는 폭 */
export const blend = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/** `a`에서 `b`를 부드럽게 파낸다 */
export const carve = (a: number, b: number, k: number): number => -blend(-a, b, k);

/** 타원체 (중심에서 본 자리와 세 반지름). 표면 가까이에서 거리에 가깝다 */
export const ellipsoid = (x: number, y: number, z: number, rx: number, ry: number, rz: number): number => {
  const k0 = length(x / rx, y / ry, z / rz);
  const k1 = length(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};

export const sphere = (x: number, y: number, z: number, r: number): number => length(x, y, z) - r;

/** 두 점을 잇는 캡슐. 반지름이 `ra`에서 `rb`로 바뀐다 */
export const limb = (
  x: number, y: number, z: number,
  ax: number, ay: number, az: number, ra: number,
  bx: number, by: number, bz: number, rb: number,
): number => {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const t = clamp01(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz));
  return length(x - ax - dx * t, y - ay - dy * t, z - az - dz * t) - (ra + (rb - ra) * t);
};

/** 크기를 `s`배 하고 (cx, cy, cz)가 원점에 오게 옮긴다 */
export const placed = (sdf: Sdf, s: number, cx: number, cy: number, cz: number): Sdf => (x, y, z) => sdf(x / s + cx, y / s + cy, z / s + cz) * s;

/** +Y 축으로 돌린다 (라디안) */
export const turned = (sdf: Sdf, angle: number): Sdf => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return (x, y, z) => sdf(c * x - s * z, y, s * x + c * z);
};

/** 고개를 든다: +X 축으로 돌려 +Z 쪽을 위로 올린다 (라디안) */
export const raised = (sdf: Sdf, angle: number): Sdf => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return (x, y, z) => sdf(x, c * y - s * z, s * y + c * z);
};
