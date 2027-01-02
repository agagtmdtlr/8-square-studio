import { noise, ramp } from './heap';
import { POOL } from './layout';

/** 못의 바닥 (docs/content/ripplePond.md "못의 바닥"): 자갈 위에 진흙과 이끼가 앉은 자리의 지도. GPU와 DOM에 의존하지 않는다 */

/** 튜닝의 물 깊이가 이 값일 때의 치수로 짓는다. 깊이를 바꾸면 셰이더가 위아래로 늘인다 */
export const BED_DEPTH = 0.35;
/** 지도의 A 1이 뜻하는 바닥의 솟음 (m) */
export const BED_RISE = 0.14;
export const BED_CELL = 0.05;
export const BED_COLUMNS = Math.round((POOL.maxX - POOL.minX) / BED_CELL);
export const BED_ROWS = Math.round((POOL.maxZ - POOL.minZ) / BED_CELL);

/** 못의 벽까지의 거리 (m) */
export const toSide = (x: number, z: number): number => Math.min(x - POOL.minX, POOL.maxX - x, z - POOL.minZ, POOL.maxZ - z);

/** 가장 깊은 곳에서 잰 바닥의 높이 (m): 벽 밑에 흙이 쌓이고 가운데는 완만하게 굽이친다 */
export function bedRise(x: number, z: number): number {
  const bank = 0.06 * ramp(1.3, 0, toSide(x, z)) * (0.35 + noise(x * 1.1 + 60, z * 1.1 + 60, 7));
  return Math.min(BED_RISE, bank + 0.075 * ramp(0.3, 0.8, noise(x * 0.42 + 30, z * 0.42 + 30, 5)));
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
      const silt = ramp(0.38, 0.72, 0.6 * noise(x * 0.5 + 11, z * 0.5 + 11, 2) + 0.28 * noise(x * 1.7, z * 1.7 + 50, 4) + 0.12 * noise(x * 6 + 20, z * 6 + 20, 9) + 0.1 * edge + 0.08 * own);
      const algae = ramp(0.4, 0.74, 0.5 * noise(x * 0.8 + 70, z * 0.8 + 70, 6) + 0.3 * noise(x * 2.6 + 9, z * 2.6 + 9, 8) + 0.2 * noise(x * 8 + 3, z * 8 + 3, 1) + 0.14 * edge + 0.1 * own);
      map.set([silt, algae, own, bedRise(x, z) / BED_RISE].map((v) => Math.round(255 * Math.min(1, Math.max(0, v)))), (j * BED_COLUMNS + i) * 4);
    }
  }
  return map;
}
