import { boxGeometry, cylinderGeometry, mergeGeometries, type Geometry } from '../../../lib/geometry';
import { BED, BEDS, CURB, LAMP, POOL, WALL } from './layout';
import { gateEave } from './gateEave';
import { KIND } from './kinds';
import { Heap, lathe, noise } from './heap';
import { block, course, courseBlocks, wallFaces, type CourseBlock } from './masonry';
import { growMoss } from './stoneMoss';
import { soilGeometry } from './soil';

export { KIND };
/** 붙박이를 나누는 재질 (그림 한 벌에 메시 하나). 석등의 불은 돌과 함께 그린다 */
export type CourtyardPart = 'wall' | 'stone' | 'soil' | 'wood' | 'cap';
type Color = readonly [number, number, number];

const STONE: Color = [0.34, 0.36, 0.33];
/** 못의 테두리와 화단의 돌 */
export const PALE: Color = [0.41, 0.42, 0.4];
const WOOD: Color = [0.2, 0.11, 0.06];

/** 꼭짓점마다 색과 재질 칸을 적는다 */
function paint(geometry: Geometry, kind: number, color: Color): Geometry {
  const n = geometry.vertexCount;
  const data = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) data.set([...color, kind], i * 4);
  geometry.deleteAttribute('uv');
  geometry.clearGroups();
  return geometry.setAttribute('color', data, 4);
}

const POOL_RING = { minX: POOL.minX - 0.012, maxX: POOL.maxX + 0.012, minZ: POOL.minZ - 0.012, maxZ: POOL.maxZ + 0.012 };
/** 못의 테두리 돌이 물 밑으로 잠긴 깊이 (m) */
export const CURB_SINK = 0.06;
/** 네모 둘레에 폭 `w`로 두르는 돌 띠 네 개의 자리: 뒤, 앞, 왼쪽, 오른쪽 */
const ringSpans = (r: typeof POOL_RING, w: number) =>
  [
    [[r.minX - w, r.maxX + w], [r.minZ - w, r.minZ]],
    [[r.minX - w, r.maxX + w], [r.maxZ, r.maxZ + w]],
    [[r.minX - w, r.minX], [r.minZ, r.maxZ]],
    [[r.maxX, r.maxX + w], [r.minZ, r.maxZ]],
  ] as const;
/** 못을 두른 돌의 덩이들: 뒤, 앞, 왼쪽, 오른쪽 (물속 벽이 이어받는다) */
export const poolBlocks = (): readonly (readonly CourseBlock[])[] => ringSpans(POOL_RING, CURB.width - 0.012).map(([x, z]) => courseBlocks(x, [0, CURB.height], z));

/** 못 둘레의 붙박이를 재질별 지오메트리로: 담·갓돌, 돌 테두리, 화단, 나무 문, 석등, 긴 의자, 화분 */
export function courtyardGeometry(): Record<CourtyardPart, Geometry> {
  const parts: Record<CourtyardPart, Geometry[]> = { wall: [], stone: [], soil: [], wood: [], cap: [] };
  const wall = new Heap();
  const stone = new Heap();
  const wood = new Heap();
  const STONEWORK = { cell: 0.065, round: 0.022, rough: 0.009, chip: 0.035 };
  const rock = (color: Color) => [...color, KIND.stone];
  const timber = (color: Color, k: number, kind: number) => [color[0] * k, color[1] * k, color[2] * k, kind];
  let plank = 0;
  /** 나무 덩이: 모서리가 닳고 결을 따라 조금 휜다 */
  const beam = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: Color) => {
    plank++;
    // 나뭇결은 긴 쪽으로 눕는다
    const long = Math.max(x1 - x0, y1 - y0, z1 - z0);
    const grain = long === x1 - x0 ? KIND.woodX : long === z1 - z0 ? KIND.woodZ : KIND.wood;
    const worn = 0.75 + 0.5 * noise(plank * 3.7, 2);
    block(wood, [x0, x1], [y0, y1], [z0, z1], { cell: 0.09, round: Math.min(0.012, Math.min(x1 - x0, y1 - y0, z1 - z0) * 0.3), rough: 0.006, chip: 0.012, seed: plank * 5.1 }, timber(color, worn, grain));
  };

  const W = WALL;
  wallFaces(wall, KIND.wall);
  parts.wall.push(wall.geometry('wall faces'));
  // 겉이 떨어져 나가도 뒤가 비지 않게 속을 채운다
  const t = 0.3;
  const back = 0.14;
  for (const [x0, x1, z0, z1] of [[W.minX - t, W.maxX + t, W.minZ - t, W.minZ - back], [W.minX - t, W.maxX + t, W.maxZ + back, W.maxZ + t], [W.minX - t, W.minX - back, W.minZ, W.maxZ], [W.maxX + back, W.maxX + t, W.minZ, W.maxZ]]) {
    parts.wall.push(paint(boxGeometry({ width: x1 - x0, height: W.height, depth: z1 - z0 }).translate((x0 + x1) / 2, W.height / 2, (z0 + z1) / 2), KIND.wall, [0.2, 0.2, 0.2]));
  }

  /** 네모 둘레에 폭 `w`의 돌 띠를 두른다 (안쪽 네모가 주어진다) */
  const ring = (r: { minX: number; maxX: number; minZ: number; maxZ: number }, w: number, y0: number, y1: number, wear: typeof STONEWORK, color: Color, sink = 0) => {
    for (const [x, z] of ringSpans(r, w)) course(stone, x, [y0, y1], z, wear, rock(color), undefined, sink);
  };
  // 갓돌은 담보다 조금 나온다
  ring({ minX: W.minX + 0.08, maxX: W.maxX - 0.08, minZ: W.minZ + 0.08, maxZ: W.maxZ - 0.08 }, 0.46, W.height, W.height + 0.14, { ...STONEWORK, cell: 0.09, chip: 0.05 }, STONE);
  // 못의 테두리는 물 쪽으로 나오지 않게 조금 물려 놓는다
  // 이 빠진 밑동이 물 밑에 잠기게 내린다. 물 높이에 두면 깨진 자리마다 검은 틈이 벌어진다
  ring(POOL_RING, CURB.width - 0.012, 0, CURB.height, STONEWORK, PALE, CURB_SINK);
  for (const { minX: x0, maxX: x1, minZ: z0, maxZ: z1 } of BEDS) {
    const e = 0.15;
    for (const [a, b, c, d] of [[x0 - e, x1 + e, z0 - e, z0], [x0 - e, x1 + e, z1, z1 + e], [x0 - e, x0, z0, z1], [x1, x1 + e, z0, z1]]) {
      // 담 속에 묻히는 쪽은 만들지 않는다
      if (b <= W.minX || a >= W.maxX || d <= W.minZ || c >= W.maxZ) continue;
      course(stone, [Math.max(a, W.minX - 0.05), Math.min(b, W.maxX + 0.05)], [0, BED.rim], [Math.max(c, W.minZ - 0.05), Math.min(d, W.maxZ + 0.05)], STONEWORK, rock(PALE), 0.78);
    }
  }
  const earth = soilGeometry({ soil: KIND.soil, pebble: KIND.pebble });
  parts.soil.push(earth.soil);
  parts.stone.push(earth.pebbles);

  // 나무 문: 앞쪽 담 가운데. 문틀, 널빤지 두 짝과 쇠 장식, 기와를 얹은 처마, 디딤돌
  const z = W.maxZ;
  const IRON: Color = [0.05, 0.05, 0.055];
  const stud = (x: number, y: number, r: number, front: number) => {
    lathe(stone, [x, front], [[r, y - r], [r * 0.95, y - r * 0.4], [r * 0.95, y + r * 0.4], [0.001, y + r]], 10, rock(IRON));
  };
  for (const s of [-1, 1]) {
    // 널 틈으로 뒤의 담이 비치지 않게 어두운 속판을 댄다
    beam(s * 0.5 - 0.5, s * 0.5 + 0.5, 0.12, 2.6, z - 0.05, z, [0.02, 0.012, 0.008]);
    beam(s * 1.05 - 0.11, s * 1.05 + 0.11, 0.1, 2.75, z - 0.2, z, WOOD);
    for (let i = 0; i < 6; i++) {
      const x = s * (0.09 + i * 0.158);
      const proud = 0.012 * noise(i * 2.3 + s, 7);
      beam(x - 0.076, x + 0.076, 0.14, 2.52, z - 0.08 - proud, z, [0.26, 0.145, 0.075]);
    }
    for (const y of [0.45, 1.3, 2.15]) {
      beam(s * 0.49 - 0.46, s * 0.49 + 0.46, y, y + 0.12, z - 0.125, z - 0.08, WOOD);
      for (let i = 0; i < 6; i++) stud(s * (0.09 + i * 0.158), y + 0.06, 0.016, z - 0.126);
    }
    // 문고리: 둥근 받침과 고리
    lathe(stone, [s * 0.17, z - 0.1], [[0.001, 1.52], [0.045, 1.53], [0.05, 1.57], [0.045, 1.61], [0.001, 1.62]], 16, rock(IRON));
    stone.net(20, 6, true, (u, v) => {
      const a = u * Math.PI * 2;
      const b = v * Math.PI * 2;
      const r = 0.062 + 0.008 * Math.cos(b);
      return { p: [s * 0.17 + Math.cos(a) * r, 1.5 + Math.sin(a) * r, z - 0.158 + 0.008 * Math.sin(b)], n: [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)], c: rock(IRON) };
    });
  }
  beam(-1.3, 1.3, 2.55, 2.75, z - 0.22, z, WOOD);
  const cap = new Heap();
  const plaster = new Heap();
  gateEave({ stone, wood, wall: plaster, cap });
  parts.cap.push(cap.geometry('eave caps'));
  parts.wall.push(plaster.geometry('eave plaster'));
  course(stone, [-1.25, 1.25], [0, 0.1], [z - 0.75, z], STONEWORK, rock(PALE), 0.8);

  // 긴 의자: 문 오른쪽. 널 넷을 가로대에 얹었다
  for (let i = 0; i < 4; i++) beam(2.1 + 0.02 * noise(i, 3), 4.3 - 0.02 * noise(i, 5), 0.475, 0.525 + 0.006 * noise(i * 3, 9), 6.05 + i * 0.127, 6.05 + i * 0.127 + 0.116, [0.25, 0.15, 0.085]);
  for (const x of [2.4, 4.0]) {
    beam(x - 0.05, x + 0.05, 0.41, 0.475, 6.07, 6.53, WOOD);
    block(stone, [x - 0.09, x + 0.09], [0, 0.41], [6.1, 6.5], { ...STONEWORK, seed: x * 9 }, rock(STONE));
  }

  // 석등: 못의 왼쪽 앞 모서리. 여섯모의 받침과 지붕은 모서리가 닳았다
  const [lx, ly, lz] = LAMP;
  const six = (a: number) => {
    const d = (((a % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3)) - Math.PI / 6;
    return Math.min(1, 0.885 / Math.cos(d) - 0.012);
  };
  const aged = (a: number, h: number) => 1 + 0.05 * (noise(Math.cos(a) * 3 + 9, Math.sin(a) * 3 + 9, h * 9) - 0.5);
  const at: readonly [number, number] = [lx, lz];
  lathe(stone, at, [[0.37, 0], [0.37, 0.07], [0.36, 0.085], [0.325, 0.095], [0.32, 0.1], [0.315, 0.15], [0.29, 0.19], [0.22, 0.215], [0.15, 0.225]], 60, rock(STONE), (a, h) => six(a) * aged(a, h));
  lathe(stone, at, [[0.16, 0.2], [0.14, 0.24], [0.122, 0.3], [0.116, 0.42], [0.136, 0.445], [0.142, 0.47], [0.136, 0.495], [0.114, 0.52], [0.114, 0.64], [0.13, 0.69], [0.16, 0.72]], 36, rock(STONE), aged);
  lathe(stone, at, [[0.13, 0.7], [0.2, 0.715], [0.27, 0.745], [0.315, 0.77], [0.325, 0.785], [0.325, 0.815], [0.31, 0.826], [0.001, 0.828]], 60, rock(STONE), (a, h) => six(a) * aged(a, h + 2));
  parts.stone.push(paint(cylinderGeometry({ radiusTop: 0.17, radiusBottom: 0.17, height: 0.3, radialSegments: 4 }).rotateY(Math.PI / 4).translate(lx, 0.98, lz), KIND.lamp, [1, 0.62, 0.28]));
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) block(stone, [lx + sx * 0.16 - 0.035, lx + sx * 0.16 + 0.035], [0.81, ly + 0.17], [lz + sz * 0.16 - 0.035, lz + sz * 0.16 + 0.035], { ...STONEWORK, round: 0.012, chip: 0.012, rough: 0.005, seed: sx * 3 + sz }, rock(STONE));
  // 지붕은 처마 끝이 살짝 들린다
  lathe(stone, at, [[0.001, 1.13], [0.3, 1.135], [0.47, 1.16], [0.495, 1.175], [0.49, 1.2], [0.44, 1.205], [0.35, 1.225], [0.26, 1.265], [0.18, 1.32], [0.12, 1.385], [0.1, 1.4]], 60, rock(STONE), (a, h) => six(a) * aged(a, h + 5));
  lathe(stone, at, [[0.1, 1.39], [0.085, 1.41], [0.06, 1.425], [0.085, 1.45], [0.096, 1.49], [0.08, 1.535], [0.045, 1.57], [0.001, 1.6]], 24, rock(STONE), aged);

  // 문 양쪽 화분: 테를 두른 질그릇
  for (const s of [-1, 1]) {
    const profile = [[0.2, 0], [0.215, 0.02], [0.215, 0.05], [0.205, 0.07], [0.225, 0.16], [0.24, 0.24], [0.248, 0.25], [0.248, 0.275], [0.246, 0.285], [0.262, 0.36], [0.272, 0.42], [0.3, 0.435], [0.312, 0.45], [0.314, 0.5], [0.302, 0.52], [0.275, 0.52], [0.262, 0.5], [0.255, 0.46]] as const;
    lathe(stone, [s * 1.75, 6.45], profile, 48, rock([0.2, 0.22, 0.22]), (a, h) => 1 + 0.02 * (noise(Math.cos(a) * 2 + s * 4 + 9, h * 4, Math.sin(a) * 2 + 9) - 0.5));
    const soil = new Heap();
    soil.net(24, 6, true, (u, v) => {
      const a = u * Math.PI * 2;
      const r = 0.262 * (1 - v) + 0.001;
      const px = s * 1.75 + Math.cos(a) * r;
      const pz = 6.45 + Math.sin(a) * r;
      return { p: [px, 0.465 + 0.05 * noise(px * 14, pz * 14) + 0.03 * v, pz], n: [0, 1, 0], c: [0.07, 0.06, 0.035, KIND.soil] };
    });
    parts.soil.push(soil.geometry('pot soil'));
  }
  parts.stone.push(stone.geometry('stonework'));
  parts.wood.push(wood.geometry('woodwork'));

  return Object.fromEntries(
    Object.entries(parts).map(([name, list]) => {
      const merged = mergeGeometries(list);
      merged.label = `courtyard ${name}`;
      return [name, name === 'stone' ? growMoss(merged) : merged];
    }),
  ) as Record<CourtyardPart, Geometry>;
}
