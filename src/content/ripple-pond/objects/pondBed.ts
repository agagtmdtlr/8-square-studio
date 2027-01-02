import { noise, ramp } from './heap';
import { POOL } from './layout';

/** 못의 바닥 (docs/content/ripplePond.md "못의 바닥"): 자갈 위에 진흙과 이끼가 앉은 자리의 지도. GPU와 DOM에 의존하지 않는다 */

/** 튜닝의 물 깊이가 이 값일 때의 치수로 짓는다. 깊이를 바꾸면 셰이더가 위아래로 늘인다 */
export const BED_DEPTH = 0.95;
/** 지도의 A 1이 뜻하는 바닥의 솟음 (m) */
export const BED_RISE = 0.83;
export const BED_CELL = 0.05;
export const BED_COLUMNS = Math.round((POOL.maxX - POOL.minX) / BED_CELL);
export const BED_ROWS = Math.round((POOL.maxZ - POOL.minZ) / BED_CELL);

/** 못의 벽까지의 거리 (m) */
export const toSide = (x: number, z: number): number => Math.min(x - POOL.minX, POOL.maxX - x, z - POOL.minZ, POOL.maxZ - z);

/** 깊은 골: 가운데 x, z, 반지름 둘, 돌아간 각, 깊이의 몫. 시작하는 자리에서 왼쪽은 깊고 오른쪽은 얕게 보인다 */
const HOLLOWS = [
  [-1.7, -2.1, 3.1, 2.2, 0.55, 1],
  [2.4, -6.3, 2.4, 1.7, -0.5, 0.86],
  [-3.9, 2.1, 1.7, 1.5, 0, 0.6],
] as const;

/** 깊은 몫 (얕은 여울 0, 가장 깊은 골 1) */
export function deepShare(x: number, z: number): number {
  // 골의 둘레가 타원으로 읽히지 않게 구불거린다
  const wx = x + 1.2 * (noise(x * 0.6 + 40, z * 0.6 + 40, 3) - 0.5);
  const wz = z + 1.2 * (noise(x * 0.6 + 80, z * 0.6 + 80, 6) - 0.5);
  let deep = 0;
  for (const [cx, cz, a, b, turn, share] of HOLLOWS) {
    const [dx, dz] = [wx - cx, wz - cz];
    const d = Math.hypot((dx * Math.cos(turn) + dz * Math.sin(turn)) / a, (dz * Math.cos(turn) - dx * Math.sin(turn)) / b);
    deep = Math.max(deep, share * ramp(1.22, 0.3, d));
  }
  return deep;
}

/** 가장 깊은 곳에서 잰 바닥의 높이 (m): 얕은 여울에서 깊은 골로 비스듬히 내려가고, 벽 밑에 흙이 쌓인다 */
export function bedRise(x: number, z: number): number {
  const bank = 0.06 * ramp(1.3, 0, toSide(x, z)) * (0.35 + noise(x * 1.1 + 60, z * 1.1 + 60, 7));
  const deep = deepShare(x, z);
  const swell = 0.11 * (1 - 0.7 * deep) * ramp(0.25, 0.8, noise(x * 0.5 + 30, z * 0.5 + 30, 5));
  return Math.min(BED_RISE, 0.69 * (1 - deep) + bank + swell);
}

/** 칸마다 R 진흙, G 이끼, B 수초의 그늘, A 바닥의 솟음 */
export function bedMap(clumps: readonly { readonly x: number; readonly z: number; readonly radius: number }[]): Uint8Array<ArrayBuffer> {
  const map = new Uint8Array(BED_COLUMNS * BED_ROWS * 4);
  const shade = new Float32Array(BED_COLUMNS * BED_ROWS);
  for (const { x, z, radius } of clumps) {
    const reach = Math.ceil((radius * 1.6) / BED_CELL);
    const ci = Math.floor((x - POOL.minX) / BED_CELL);
    const cj = Math.floor((z - POOL.minZ) / BED_CELL);
    for (let j = Math.max(0, cj - reach); j <= Math.min(BED_ROWS - 1, cj + reach); j++) {
      for (let i = Math.max(0, ci - reach); i <= Math.min(BED_COLUMNS - 1, ci + reach); i++) {
        const d = Math.hypot((i - ci) * BED_CELL, (j - cj) * BED_CELL) / radius;
        shade[j * BED_COLUMNS + i] = Math.max(shade[j * BED_COLUMNS + i], ramp(1.6, 0.3, d));
      }
    }
  }
  for (let j = 0; j < BED_ROWS; j++) {
    for (let i = 0; i < BED_COLUMNS; i++) {
      const x = POOL.minX + (i + 0.5) * BED_CELL;
      const z = POOL.minZ + (j + 0.5) * BED_CELL;
      const edge = ramp(0.9, 0, toSide(x, z));
      const own = shade[j * BED_COLUMNS + i];
      // 잔 흙은 깊은 데로 모이고, 이끼는 볕이 드는 얕은 데에 짙다
      const deep = deepShare(x, z);
      const silt = ramp(0.38, 0.72, 0.6 * noise(x * 0.5 + 11, z * 0.5 + 11, 2) + 0.28 * noise(x * 1.7, z * 1.7 + 50, 4) + 0.12 * noise(x * 6 + 20, z * 6 + 20, 9) + 0.1 * edge + 0.08 * own + 0.16 * deep - 0.05);
      const algae = ramp(0.4, 0.74, 0.5 * noise(x * 0.8 + 70, z * 0.8 + 70, 6) + 0.3 * noise(x * 2.6 + 9, z * 2.6 + 9, 8) + 0.2 * noise(x * 8 + 3, z * 8 + 3, 1) + 0.14 * edge + 0.1 * own + 0.05 - 0.14 * deep);
      map.set([silt, algae, own, bedRise(x, z) / BED_RISE].map((v) => Math.round(255 * Math.min(1, Math.max(0, v)))), (j * BED_COLUMNS + i) * 4);
    }
  }
  return map;
}
