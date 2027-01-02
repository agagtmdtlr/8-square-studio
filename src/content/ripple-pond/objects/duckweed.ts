import { noise, ramp } from './heap';
import { POOL } from './layout';
import { LOTUS } from './marsh';
import { toSide } from './pondBed';

/** 물 위에 깔린 개구리밥 (docs/content/ripplePond.md "개구리밥"): 모여 자란 자리의 지도. GPU와 DOM에 의존하지 않는다 */

export const WEED_CELL = 0.1;
export const WEED_COLUMNS = Math.round((POOL.maxX - POOL.minX) / WEED_CELL);
export const WEED_ROWS = Math.round((POOL.maxZ - POOL.minZ) / WEED_CELL);

/** 물결과 비침이 보이게 비워 두는 물: 가운데 x, z와 반지름 둘 */
const OPEN = [[-0.3, -1.1, 1.9, 1.7], [0.9, -6.9, 1.7, 1.3]] as const;

/** 그 자리를 덮은 몫 0~1. 바람이 몰아 준 벽 쪽과, 줄기에 걸린 연잎 둘레에 모인다 */
export function weedShare(x: number, z: number): number {
  const edge = ramp(1.5, 0, toSide(x, z));
  let caught = 0;
  for (const [cx, cz, spread] of LOTUS) caught = Math.max(caught, ramp(spread * 1.5, spread * 0.4, Math.hypot(x - cx, z - cz)));
  let open = 0;
  for (const [cx, cz, a, b] of OPEN) open = Math.max(open, ramp(1.25, 0.6, Math.hypot((x - cx) / a, (z - cz) / b)));
  const drift = 0.65 * noise(x * 0.55 + 21, z * 0.55 + 33, 4) + 0.35 * noise(x * 1.5 + 8, z * 1.5 + 61, 7);
  return ramp(0.47, 0.84, drift + 0.24 * edge + 0.2 * caught - 0.6 * open);
}

/** 칸마다 R에 덮은 몫 */
export function weedMap(): Uint8Array<ArrayBuffer> {
  const map = new Uint8Array(WEED_COLUMNS * WEED_ROWS * 4);
  for (let j = 0; j < WEED_ROWS; j++) for (let i = 0; i < WEED_COLUMNS; i++) map[(j * WEED_COLUMNS + i) * 4] = Math.round(255 * weedShare(POOL.minX + (i + 0.5) * WEED_CELL, POOL.minZ + (j + 0.5) * WEED_CELL));
  return map;
}
