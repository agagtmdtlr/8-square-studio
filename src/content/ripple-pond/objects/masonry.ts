import { Heap, noise, pick, ramp } from './heap';
import { KIND } from './kinds';
import { WALL } from './layout';
import { SEAM_HINT } from './stoneMoss';

/** 돌일과 나무일: 깨지고 닳은 돌 덩이, 회벽이 떨어져 속돌이 드러난 담 (docs/content/ripplePond.md "메쉬") */

export interface Wear {
  /** 그물 간격 (m) */
  readonly cell: number;
  /** 모서리를 둥글리는 반지름 */
  readonly round: number;
  /** 겉면의 울퉁불퉁함 (m) */
  readonly rough: number;
  /** 모서리가 떨어져 나간 깊이 (m) */
  readonly chip: number;
  /** 덩이마다 다른 모양을 내는 수 */
  readonly seed: number;
  /** 윗면이 기운 몫 [x, z] */
  readonly tilt?: readonly [number, number];
}

type Span = readonly [number, number];

/** 한 축의 칸: 둥근 모서리에 세 줄을 더 둔다 */
function ticks([a, b]: Span, round: number, cell: number): number[] {
  const r = Math.min(round, (b - a) * 0.45);
  const n = Math.max(1, Math.round((b - a - 2 * r) / cell));
  const inner = Array.from({ length: n + 1 }, (_, i) => a + r + ((b - a - 2 * r) * i) / n);
  return [a, a + r * 0.3, ...inner, b - r * 0.3, b];
}

/** 덩이 하나. 바닥에 닿은 밑면은 보이지 않아 만들지 않는다 */
export function block(heap: Heap, x: Span, y: Span, z: Span, wear: Wear, color: readonly number[]): void {
  const axes = [x, y, z];
  const grid = axes.map((s) => ticks(s, wear.round, wear.cell));
  const top = grid.map((g) => g.length - 1);
  const base = heap.count;
  const first = heap.index.length;
  const known = new Int32Array((top[0] + 1) * (top[1] + 1) * (top[2] + 1)).fill(-1);
  const s = wear.seed;
  const limit = axes.map(([a, b]) => Math.min(wear.round, (b - a) * 0.45));
  const clamp = (v: number, m: number) => Math.min(axes[m][1] - limit[m], Math.max(axes[m][0] + limit[m], v));
  const edgeOf = (v: number, m: number) => Math.min(v - axes[m][0], axes[m][1] - v);
  // 꼭짓점이 많아 배열을 새로 만들지 않고 셈한다
  const point = (i: number, j: number, k: number): number => {
    const key = i + (top[0] + 1) * (j + (top[1] + 1) * k);
    if (known[key] >= 0) return known[key];
    const qx = grid[0][i];
    const qy = grid[1][j];
    const qz = grid[2][k];
    // 모서리를 둥글린 상자: 안쪽 상자에서 반지름만큼 나온다
    const cx = clamp(qx, 0);
    const cy = clamp(qy, 1);
    const cz = clamp(qz, 2);
    const length = Math.hypot(qx - cx, qy - cy, qz - cz) || 1;
    const nx = (qx - cx) / length;
    const ny = (qy - cy) / length;
    const nz = (qz - cz) / length;
    // 모서리까지의 거리 (세 축 가운데 두 번째로 가까운 면)일수록 잘 떨어져 나간다
    const ex = edgeOf(qx, 0);
    const ey = edgeOf(qy, 1);
    const ez = edgeOf(qz, 2);
    const edge = ramp(0.09, 0, Math.max(Math.min(ex, ey), Math.min(Math.max(ex, ey), ez)));
    const bite = edge > 0 ? ramp(0.56, 0.78, noise(qx * 7 + s, qy * 7 + s * 0.37, qz * 7)) * wear.chip * edge : 0;
    const coarse = noise(qx * 5 + s, qy * 5, qz * 5 + s) - 0.5;
    const fine = noise(qx * 19, qy * 19 + s, qz * 19) - 0.5;
    const out = Math.min(wear.round, length) + (coarse * 1.3 + fine * 0.7) * wear.rough - bite;
    let py = cy + ny * out;
    if (wear.tilt) py += ((qx - (x[0] + x[1]) / 2) * wear.tilt[0] + (qz - (z[0] + z[1]) / 2) * wear.tilt[1]) * ((qy - y[0]) / (y[1] - y[0]));
    // 떨어져 나간 자리는 속살이 드러나 조금 밝다
    const fresh = 0.94 + 0.35 * (bite / Math.max(wear.chip, 1e-6)) + 0.125 * coarse;
    const at = heap.count;
    heap.position.push(cx + nx * out, Math.max(py, Math.min(0, y[0])), cz + nz * out);
    heap.normal.push(nx, ny, nz);
    // 덩이의 옆 모서리와 밑동: 이끼가 앉을 이음매다 (`growMoss`가 읽는다)
    const seam = color[3] === KIND.stone ? SEAM_HINT * Math.max(ramp(0.07, 0, Math.min(ex, ez)) * ramp(0.02, 0.06, Math.max(ex, ez)), ramp(0.09, 0, qy - y[0])) : 0;
    heap.color.push(color[0] * fresh, color[1] * fresh, color[2] * fresh, color[3] + seam);
    known[key] = at;
    return at;
  };
  const quad = (a: number, b: number, c: number, d: number) => heap.face(a, b, c, b, d, c);
  for (const k of [0, top[2]]) for (let i = 0; i < top[0]; i++) for (let j = 0; j < top[1]; j++) quad(point(i, j, k), point(i + 1, j, k), point(i, j + 1, k), point(i + 1, j + 1, k));
  for (const i of [0, top[0]]) for (let k = 0; k < top[2]; k++) for (let j = 0; j < top[1]; j++) quad(point(i, j, k), point(i, j, k + 1), point(i, j + 1, k), point(i, j + 1, k + 1));
  for (const j of y[0] <= 0 ? [top[1]] : [0, top[1]]) for (let i = 0; i < top[0]; i++) for (let k = 0; k < top[2]; k++) quad(point(i, j, k), point(i + 1, j, k), point(i, j, k + 1), point(i + 1, j, k + 1));
  heap.smooth(base, first);
}

/** 띠를 나눈 덩이 하나: 띠를 따라 시작과 끝, 밝기, 따뜻한 기운 */
export interface CourseBlock {
  readonly from: number;
  readonly to: number;
  readonly shade: number;
  readonly warm: number;
}

/** 띠를 어디서 끊고 덩이마다 어떤 색조를 주는가. 못의 물속 벽(`pondMaterial.ts`)이 테두리 돌의 이음매를 이어받으려고 함께 읽는다 */
export function courseBlocks(x: Span, y: Span, z: Span, length = 0.95): readonly CourseBlock[] {
  const span = x[1] - x[0] > z[1] - z[0] ? x : z;
  const count = Math.max(1, Math.round((span[1] - span[0]) / length));
  const seed = x[0] * 3.7 + z[0] * 9.1 + y[0] * 5.3 + 40;
  const cut = (i: number) => (i === 0 || i === count ? span[0] + ((span[1] - span[0]) * i) / count : span[0] + ((span[1] - span[0]) * (i + (pick(i, seed, 1) - 0.5) * 0.4)) / count);
  return Array.from({ length: count }, (_, i) => ({ from: cut(i), to: cut(i + 1), shade: 0.78 + 0.44 * pick(i, seed, 2), warm: (pick(i, seed, 3) - 0.5) * 0.12 }));
}

/** 길쭉한 띠를 길이가 조금씩 다른 덩이로 나눠 놓는다. 틈 사이로는 안쪽에 묻힌 심이 보인다. `sink`만큼 밑동을 더 내린다 */
export function course(heap: Heap, x: Span, y: Span, z: Span, wear: Omit<Wear, 'seed' | 'tilt'>, color: readonly number[], length = 0.95, sink = 0): void {
  const along = x[1] - x[0] > z[1] - z[0] ? 0 : 1;
  const seed = x[0] * 3.7 + z[0] * 9.1 + y[0] * 5.3 + 40;
  courseBlocks(x, y, z, length).forEach(({ from, to, shade, warm }, i) => {
    const s: Span = [from + 0.005, to - 0.005];
    const lift = (pick(i, seed, 4) - 0.5) * 0.012;
    const shift = (pick(i, seed, 5) - 0.5) * 0.012;
    const slide = ([a, b]: Span): Span => [a + shift, b + shift];
    block(heap, along === 0 ? s : slide(x), [y[0] - sink, y[1] + lift], along === 0 ? slide(z) : s, { ...wear, seed: seed + i * 7.3, tilt: [(pick(i, seed, 6) - 0.5) * 0.02, (pick(i, seed, 7) - 0.5) * 0.02] }, [
      color[0] * shade * (1 + warm),
      color[1] * shade,
      color[2] * shade * (1 - warm),
      color[3],
    ]);
  });
  // 덩이 사이의 어두운 심
  const inset = Math.min(0.06, (x[1] - x[0]) * 0.4, (z[1] - z[0]) * 0.4);
  const core = heap.count;
  const first = heap.index.length;
  const low = Math.max(0, y[0]);
  for (const [cx, cy, cz] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]]) {
    heap.point(
      [cx ? x[1] - inset : x[0] + inset, cy ? y[1] - Math.min(inset, (y[1] - y[0]) * 0.5) : low, cz ? z[1] - inset : z[0] + inset],
      [cx - 0.5, cy - 0.5, cz - 0.5],
      [color[0] * 0.25, color[1] * 0.25, color[2] * 0.25, color[3]],
    );
  }
  for (const f of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 4, 5], [2, 3, 6, 7], [0, 2, 4, 6], [1, 3, 5, 7]]) heap.face(core + f[0], core + f[1], core + f[2], core + f[1], core + f[3], core + f[2]);
  heap.smooth(core, first);
}

/** 담의 그물 간격 (m) */
const WALL_CELL = 0.045;

/** 담의 겉: 배가 나오고 꺼진 회벽. 회가 떨어진 자리에는 켜켜이 쌓은 속돌이 드러난다. `s`는 담을 따라 간 거리, `still`은 고르게 둘 몫 (문 둘레) */
function wallAt(s: number, y: number, side: number, still: number): { readonly depth: number; readonly color: readonly number[] } {
  const u = s + side * 37;
  const swell = 0.06 * (noise(u * 0.45, y * 0.6) - 0.5) + 0.022 * (noise(u * 1.9, y * 1.9, 3) - 0.5) + 0.009 * (noise(u * 7, y * 7, 5) - 0.5);
  const broken = 0.62 * noise(u * 0.55, y * 0.8, 9) + 0.26 * noise(u * 1.9, y * 2.3, 11) + 0.12 * noise(u * 8, y * 8, 13) + 0.07 * ramp(1.3, 0.2, y);
  const bare = ramp(0.562, 0.578, broken) * (1 - still);
  if (bare <= 0) {
    // 떨어진 자리 둘레의 회는 들떠 조금 부푼다
    return { depth: swell * (1 - still) + 0.012 * ramp(0.5, 0.562, broken) * (1 - still), color: [0.333, 0.333, 0.333] };
  }
  const tall = 0.23;
  const row = Math.floor(y / tall + 0.25 * noise(u * 0.8, 1, 17));
  const ry = y / tall + 0.25 * noise(u * 0.8, 1, 17) - row;
  const wide = 0.34 + 0.16 * pick(row, side, 19);
  const q = u / wide + pick(row, side, 23);
  const col = Math.floor(q);
  const rx = q - col;
  const gap = Math.min(Math.min(rx, 1 - rx) * wide, Math.min(ry, 1 - ry) * tall);
  const proud = pick(row, col, side);
  const stone = ramp(0.006, 0.045, gap) * (0.045 + 0.03 * proud) + 0.012 * (noise(u * 11, y * 11, col) - 0.5);
  const shade = ramp(0.004, 0.02, gap) * (0.2 + 0.2 * pick(col, row, 29)) + 0.05;
  const warm = 0.05 * (pick(col, row, 31) - 0.5);
  const mix = (a: number, b: number) => a + (b - a) * bare;
  return { depth: mix(swell * (1 - still), swell * 0.5 - 0.095 + stone), color: [mix(0.333, shade * 0.97 + warm), mix(0.333, shade), mix(0.333, shade * 1.03 - warm)] };
}

/** 안쪽을 보는 담 네 쪽: 끝과 끝, 안뜰을 보는 쪽 */
export const WALL_SIDES: readonly { readonly from: readonly [number, number]; readonly to: readonly [number, number]; readonly inward: readonly [number, number] }[] = [
  { from: [WALL.minX, WALL.minZ], to: [WALL.maxX, WALL.minZ], inward: [0, 1] },
  { from: [WALL.minX, WALL.maxZ], to: [WALL.maxX, WALL.maxZ], inward: [0, -1] },
  { from: [WALL.minX, WALL.minZ], to: [WALL.minX, WALL.maxZ], inward: [1, 0] },
  { from: [WALL.maxX, WALL.minZ], to: [WALL.maxX, WALL.maxZ], inward: [-1, 0] },
];

/** 담 하나의 그물: 꼭짓점마다 안쪽으로 나온 깊이와 색. 담의 겉과 물길(`wallWater.ts`)이 함께 읽는다 */
export interface WallGrid {
  readonly length: number;
  readonly columns: number;
  readonly rows: number;
  readonly depth: Float32Array;
  readonly color: readonly (readonly number[])[];
}

let grids: readonly WallGrid[] | null = null;
export function wallGrid(): readonly WallGrid[] {
  return (grids ??= WALL_SIDES.map(({ from, to }, side) => {
    const { height } = WALL;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const columns = Math.round(length / WALL_CELL);
    const rows = Math.round(height / WALL_CELL);
    const depth = new Float32Array((columns + 1) * (rows + 1));
    const color: (readonly number[])[] = [];
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= columns; i++) {
        const u = i / columns;
        const y = (j / rows) * height;
        // 구석과 문 둘레, 갓돌 밑은 곧게 두어 틈이 벌어지지 않게 한다
        const door = side === 1 ? ramp(1.75, 1.4, Math.abs(from[0] + (to[0] - from[0]) * u)) * ramp(3.4, 3.1, y) : 0;
        const at = wallAt(u * length, y, side, Math.max(door, ramp(0.12, 0, Math.min(u, 1 - u) * length), ramp(height - 0.12, height, y)));
        depth[color.length] = at.depth;
        color.push(at.color);
      }
    }
    return { length, columns, rows, depth, color };
  }));
}

export function wallFaces(heap: Heap, kind: number): void {
  WALL_SIDES.forEach(({ from, to, inward }, side) => {
    const { columns, rows, depth, color } = wallGrid()[side];
    heap.net(columns, rows, false, (u, v) => {
      const at = Math.round(u * columns) + Math.round(v * rows) * (columns + 1);
      const x = from[0] + (to[0] - from[0]) * u;
      const z = from[1] + (to[1] - from[1]) * u;
      return { p: [x + inward[0] * depth[at], v * WALL.height, z + inward[1] * depth[at]], n: [inward[0], 0, inward[1]], c: [...color[at], kind] };
    });
  });
}
