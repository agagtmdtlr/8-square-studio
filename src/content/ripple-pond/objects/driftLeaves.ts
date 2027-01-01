import { Geometry } from '../../../lib/geometry';
import { POOL } from './layout';

/** 물에 뜬 낙엽 (docs/content/ripplePond.md "물 위의 낙엽"). GPU와 DOM에 의존하지 않는다 */

/** 낙엽 수의 위쪽 한계 */
export const MAX_DRIFT = 64;
/** 못을 나눈 1m 칸. 물의 픽셀은 제 칸에 닿는 잎만 본다 */
export const DRIFT_COLUMNS = Math.ceil(POOL.maxX - POOL.minX);
export const DRIFT_ROWS = Math.ceil(POOL.maxZ - POOL.minZ);
/** 칸마다 적는 잎 번호의 수 (`vec4f` 넷). 남는 자리는 -1 */
export const DRIFT_STRIDE = 16;
/** 그림 `courtyard/drift-*`의 칸 (가로 4, 세로 2)마다 잎의 키(m). 잎자루까지 잰다 */
export const DRIFT_SIZES = [0.23, 0.2, 0.22, 0.2, 0.13, 0.14, 0.16, 0.15] as const;
/** 잎 하나의 칸 수. 물결 하나(0.11m)를 따라 휠 만큼 */
const GRID = 10;

/** 잎 하나의 그물: 위치의 x·y가 그림 칸 안의 자리(0~1, y는 위가 잎끝) */
export function driftGeometry(): Geometry {
  const position: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) position.push(i / GRID, j / GRID, 0);
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const a = j * (GRID + 1) + i;
      index.push(a, a + 1, a + GRID + 1, a + 1, a + GRID + 2, a + GRID + 1);
    }
  }
  return new Geometry('drift leaves').setAttribute('position', new Float32Array(position), 3).setIndex(index);
}

const part = (v: number): number => v - Math.floor(v);

/** 처음 자리. 잎마다 여덟 수: 자리 x, 자리 z, 방향(라디안), 키(m) / 빠르기 x, 빠르기 z, 도는 빠르기, 그림 칸 */
export function driftStart(): Float32Array<ArrayBuffer> {
  const out = new Float32Array(MAX_DRIFT * 8);
  for (let i = 0; i < MAX_DRIFT; i++) {
    const cell = (i * 5 + (i >> 3)) % DRIFT_SIZES.length;
    const size = DRIFT_SIZES[cell] * (0.85 + 0.3 * part(i * 0.7548));
    // 셋에 하나는 앞의 잎 곁에 모인다. 나머지는 흩어지되 시작 시점에 가까운 앞쪽에 조금 더 많다
    let x = POOL.minX + (POOL.maxX - POOL.minX) * part(0.31 + i * 0.7548777);
    let z = POOL.minZ + (POOL.maxZ - POOL.minZ) * part(0.62 + i * 0.5698403) ** 0.7;
    if (i % 3 === 2) {
      x = out[(i - 1) * 8] + Math.cos(i * 2.4) * 0.24;
      z = out[(i - 1) * 8 + 1] + Math.sin(i * 2.4) * 0.24;
    }
    const edge = size * 0.5;
    out.set([Math.min(POOL.maxX - edge, Math.max(POOL.minX + edge, x)), Math.min(POOL.maxZ - edge, Math.max(POOL.minZ + edge, z)), i * 2.39996, size, 0, 0, 0, cell], i * 8);
  }
  return out;
}
