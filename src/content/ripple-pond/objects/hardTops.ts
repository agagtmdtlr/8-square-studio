import type { Geometry } from '../../../lib/geometry';
import { POOL, WALL } from './layout';
import { floorRise } from './pavement';

/**
 * 빗방울이 위에서 처음 만나는 면의 지도 (docs/content/ripplePond.md "튀는 빗물"). 안뜰을 위에서 내려다보며 칸마다 가장 높은 면을 찾는다.
 * 칸의 값: 딱딱한 면이면 그 높이(m), 물이면 0, 흙처럼 무른 면이면 -1. GPU와 DOM에 의존하지 않는다.
 */
export const TOPS = { cell: 0.05, edge: 0.35 } as const;
/** 담 위의 갓돌까지 든다 */
export const TOPS_MIN = [WALL.minX - TOPS.edge, WALL.minZ - TOPS.edge] as const;
export const TOPS_COLUMNS = Math.ceil((WALL.maxX - WALL.minX + TOPS.edge * 2) / TOPS.cell);
export const TOPS_ROWS = Math.ceil((WALL.maxZ - WALL.minZ + TOPS.edge * 2) / TOPS.cell);
/** 바닥돌은 이보다 솟아야 물 밖이다 */
export const DRY = 0.008;

/** 삼각형을 칸에 채우며 칸 가운데의 높이가 더 높으면 `put`한다 */
function raster(geometry: Geometry, put: (cell: number, y: number) => void): void {
  const p = geometry.attribute('position').array;
  const index = geometry.index;
  const count = index ? index.length : p.length / 3;
  for (let f = 0; f < count; f += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => (index ? index[f + k] : f + k) * 3);
    const ax = (p[a] - TOPS_MIN[0]) / TOPS.cell - 0.5;
    const az = (p[a + 2] - TOPS_MIN[1]) / TOPS.cell - 0.5;
    const bx = (p[b] - TOPS_MIN[0]) / TOPS.cell - 0.5;
    const bz = (p[b + 2] - TOPS_MIN[1]) / TOPS.cell - 0.5;
    const cx = (p[c] - TOPS_MIN[0]) / TOPS.cell - 0.5;
    const cz = (p[c + 2] - TOPS_MIN[1]) / TOPS.cell - 0.5;
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    // 곧게 선 면은 위에서 보이지 않는다
    if (Math.abs(area) < 1e-7) continue;
    const x1 = Math.min(TOPS_COLUMNS - 1, Math.floor(Math.max(ax, bx, cx)));
    const z1 = Math.min(TOPS_ROWS - 1, Math.floor(Math.max(az, bz, cz)));
    for (let z = Math.max(0, Math.ceil(Math.min(az, bz, cz))); z <= z1; z++) {
      for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= x1; x++) {
        const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area;
        const v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        put(x + z * TOPS_COLUMNS, p[a + 1] + (p[b + 1] - p[a + 1]) * u + (p[c + 1] - p[a + 1]) * v);
      }
    }
  }
}

/** 딱딱한 것(돌·나무·기와)과 무른 것(흙)의 모형에서 지도를 만든다. 바닥돌의 높이는 `floorRise`에서 온다 */
export function hardTops(hard: readonly Geometry[], soft: readonly Geometry[]): Float32Array<ArrayBuffer> {
  const tops = new Float32Array(TOPS_COLUMNS * TOPS_ROWS);
  for (let z = 0; z < TOPS_ROWS; z++) {
    for (let x = 0; x < TOPS_COLUMNS; x++) {
      const px = TOPS_MIN[0] + (x + 0.5) * TOPS.cell;
      const pz = TOPS_MIN[1] + (z + 0.5) * TOPS.cell;
      const pool = px > POOL.minX && px < POOL.maxX && pz > POOL.minZ && pz < POOL.maxZ;
      const rise = pool ? 0 : floorRise(px, pz);
      tops[x + z * TOPS_COLUMNS] = rise > DRY ? rise : 0;
    }
  }
  for (const geometry of hard) raster(geometry, (cell, y) => (tops[cell] = Math.max(tops[cell], y)));
  const earth = new Float32Array(tops.length).fill(-Infinity);
  for (const geometry of soft) raster(geometry, (cell, y) => (earth[cell] = Math.max(earth[cell], y)));
  for (let i = 0; i < tops.length; i++) if (earth[i] > tops[i]) tops[i] = -1;
  return tops;
}
