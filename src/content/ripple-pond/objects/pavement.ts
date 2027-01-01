import type { Geometry } from '../../../lib/geometry';
import { Heap, noise, ramp } from './heap';
import { BEDS, CURB, POOL, WALL } from './layout';

/**
 * 못 둘레의 바닥: 꺼지고 솟은 바닥돌(`groundGeometry`)과 그 낮은 곳에 고인 물의 판(`puddleGeometry`)은 따로 된 두 메시다 (docs/content/ripplePond.md "젖은 바닥").
 * 물은 못과 같은 높이(y = 0)라 뒤집어 그린 안뜰이 그대로 거울상이고, 바닥이 물 위로 솟은 데가 물가가 된다.
 */

/** 바닥의 넓은 기복 (월드 y, 돌 하나하나의 높이는 빼고). 0보다 낮은 곳에 물이 고인다. 처마 밑은 높아 마른 편이다 */
export function floorRise(x: number, z: number): number {
  const n = 0.65 * noise(x * 0.55 + 40, z * 0.55 + 40, 3) + 0.35 * noise(x * 1.5 + 40, z * 1.5 + 40, 5);
  const eaves = ramp(1.9, 1.4, Math.abs(x)) * ramp(5.8, 6.4, z);
  return Math.max(-0.085, Math.min(0.05, 0.002 - 0.34 * (n - 0.5) + 0.04 * eaves));
}

/** 화단의 흙과 돌에 덮여 보이지 않는 자리 */
const buried = (x: number, z: number): boolean => BEDS.some((b) => x > b.minX - 0.02 && x < b.maxX + 0.02 && z > b.minZ - 0.02 && z < b.maxZ + 0.02);

/** 못과 담 사이를 `cell` 간격으로 덮는 그물. 화단에 덮인 칸은 뺀다 */
function cover(heap: Heap, cell: number, at: (x: number, z: number) => void): void {
  // 돌 테두리의 이가 빠진 자리로 밑이 비지 않게 그 밑까지 깐다
  const under = CURB.width - 0.12;
  const hole = { minX: POOL.minX - under, maxX: POOL.maxX + under, minZ: POOL.minZ - under, maxZ: POOL.maxZ + under };
  const out = 0.1;
  for (const [x0, x1, z0, z1] of [
    [WALL.minX - out, WALL.maxX + out, WALL.minZ - out, hole.minZ],
    [WALL.minX - out, WALL.maxX + out, hole.maxZ, WALL.maxZ + out],
    [WALL.minX - out, hole.minX, hole.minZ, hole.maxZ],
    [hole.maxX, WALL.maxX + out, hole.minZ, hole.maxZ],
  ]) {
    const nx = Math.ceil((x1 - x0) / cell);
    const nz = Math.ceil((z1 - z0) / cell);
    const known = new Int32Array((nx + 1) * (nz + 1)).fill(-1);
    const point = (i: number, j: number): number => {
      const key = j * (nx + 1) + i;
      if (known[key] < 0) {
        known[key] = heap.count;
        at(x0 + ((x1 - x0) * i) / nx, z0 + ((z1 - z0) * j) / nz);
      }
      return known[key];
    };
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        if (buried(x0 + ((x1 - x0) * (i + 0.5)) / nx, z0 + ((z1 - z0) * (j + 0.5)) / nz)) continue;
        const a = point(i, j);
        const b = point(i + 1, j);
        const c = point(i, j + 1);
        const d = point(i + 1, j + 1);
        heap.face(a, c, b, b, c, d);
      }
    }
  }
}

/** 바닥돌의 그물. 돌 하나하나의 높이는 셰이더가 스캔 그림에서 읽어 더한다 */
export function groundGeometry(): Geometry {
  const heap = new Heap();
  const e = 0.05;
  cover(heap, 0.035, (x, z) => heap.point([x, floorRise(x, z), z], [floorRise(x - e, z) - floorRise(x + e, z), 2 * e, floorRise(x, z - e) - floorRise(x, z + e)], [0, 0, 0, 0]));
  return heap.geometry('courtyard ground').deleteAttribute('color');
}

/** 고인 물의 판 (y = 0). `uv.x`는 그 밑 바닥의 넓은 기복이라 픽셀이 물의 깊이를 안다 */
export function puddleGeometry(): Geometry {
  const heap = new Heap();
  const rise: number[] = [];
  cover(heap, 0.1, (x, z) => {
    heap.point([x, 0, z], [0, 1, 0], [0, 0, 0, 0]);
    rise.push(floorRise(x, z), 0);
  });
  return heap.geometry('courtyard puddle').deleteAttribute('color').deleteAttribute('normal').setAttribute('uv', new Float32Array(rise), 2);
}
