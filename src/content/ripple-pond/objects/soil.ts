import type { Geometry } from '../../../lib/geometry';
import { createRandom } from '../../../lib/math/random';
import { Heap, noise, ramp } from './heap';
import { BED, BEDS, TREES } from './layout';

/** 화단의 흙: 울퉁불퉁한 땅과 그 위의 흙덩이·자갈 (docs/content/ripplePond.md "흙"). GPU와 DOM에 의존하지 않는다 */

/** 흙의 높이 (월드 y). 돌 테두리 곁은 낮고 안쪽은 둔덕과 골이 지며, 나무 밑동은 뿌리에 들려 솟는다 */
export function soilHeight(x: number, z: number): number {
  let inside = 0;
  for (const b of BEDS) inside = Math.max(inside, Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z));
  const mound = 0.15 * noise(x * 1.3 + 3, z * 1.3) + 0.075 * noise(x * 3.7, z * 3.7 + 9) + 0.035 * noise(x * 9.1 + 5, z * 9.1);
  const crumbs = 0.02 * noise(x * 23, z * 23);
  let roots = 0;
  for (const t of TREES) roots += 0.09 * Math.exp(-((x - t.x) ** 2 + (z - t.z) ** 2) / 0.2);
  return BED.soil - 0.07 + crumbs + (mound + roots) * ramp(-0.02, 0.4, inside);
}

/** 땅을 나누는 간격 (m) */
const STEP = 0.065;

/** 화단 바닥의 흙과 흙덩이(`soil`), 자갈(`pebbles`). `kinds`는 꼭짓점 색 w에 적을 재질 칸 */
export function soilGeometry(kinds: { readonly soil: number; readonly pebble: number }, seed = 11): { readonly soil: Geometry; readonly pebbles: Geometry } {
  const random = createRandom(seed);
  const soil = new Heap();
  const pebbles = new Heap();
  const earth = [0.07, 0.06, 0.035, kinds.soil];
  for (const b of BEDS) {
    const nx = Math.ceil((b.maxX - b.minX) / STEP);
    const nz = Math.ceil((b.maxZ - b.minZ) / STEP);
    const base = soil.count;
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = b.minX + ((b.maxX - b.minX) * i) / nx;
        const z = b.minZ + ((b.maxZ - b.minZ) * j) / nz;
        const e = 0.03;
        soil.point([x, soilHeight(x, z), z], [soilHeight(x - e, z) - soilHeight(x + e, z), 2 * e, soilHeight(x, z - e) - soilHeight(x, z + e)], earth);
        if (i < nx && j < nz) {
          const a = base + j * (nx + 1) + i;
          soil.face(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
        }
      }
    }
  }

  /** 찌그러진 돌멩이 하나: 반쯤 묻힌다 */
  const lump = (heap: Heap, x: number, z: number, r: number, flat: number, color: readonly number[], sides: number, rings: number) => {
    const y = soilHeight(x, z) + r * flat * 0.25;
    const turn = random() * Math.PI * 2;
    const long = 0.75 + random() * 0.6;
    const salt = random() * 90;
    const base = heap.count;
    for (let j = 0; j <= rings; j++) {
      const a = (j / rings) * Math.PI;
      for (let i = 0; i < sides; i++) {
        const t = (i / sides) * Math.PI * 2;
        const d = [Math.sin(a) * Math.cos(t), Math.cos(a), Math.sin(a) * Math.sin(t)];
        const k = r * (0.72 + 0.5 * noise(d[0] * 1.6 + salt, d[2] * 1.6 + d[1] * 1.3 + salt));
        const u = d[0] * k * long;
        const w = d[2] * k;
        const at = [x + u * Math.cos(turn) - w * Math.sin(turn), y + d[1] * k * flat, z + u * Math.sin(turn) + w * Math.cos(turn)];
        const nu = d[0] / long;
        heap.point(at, [nu * Math.cos(turn) - d[2] * Math.sin(turn), d[1] / flat, nu * Math.sin(turn) + d[2] * Math.cos(turn)], color);
        if (j < rings) {
          const p = base + j * sides + i;
          const q = base + j * sides + ((i + 1) % sides);
          heap.face(p, q, p + sides, q, q + sides, p + sides);
        }
      }
    }
  };
  for (const b of BEDS) {
    const area = (b.maxX - b.minX) * (b.maxZ - b.minZ);
    const spot = (): [number, number] => [b.minX + 0.05 + random() * (b.maxX - b.minX - 0.1), b.minZ + 0.05 + random() * (b.maxZ - b.minZ - 0.1)];
    for (let i = 0; i < area * 60; i++) lump(soil, ...spot(), 0.012 + 0.04 * random() ** 3, 0.75, earth, 6, 4);
    // 자갈은 군데군데 모인다
    for (let i = 0; i < area * 45; i++) {
      const [x, z] = spot();
      if (noise(x * 1.7 + 40, z * 1.7) < 0.35 + 0.35 * random()) continue;
      const shade = 0.2 + 0.3 * random();
      const warm = random() * 0.06;
      lump(pebbles, x, z, 0.012 + 0.05 * random() ** 3, 0.6, [shade + warm, shade, shade - warm, kinds.pebble], 8, 5);
    }
  }
  return { soil: soil.geometry('courtyard soil'), pebbles: pebbles.geometry('courtyard pebbles') };
}
