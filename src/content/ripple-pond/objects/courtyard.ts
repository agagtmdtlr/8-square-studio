import { boxGeometry, cylinderGeometry, mergeGeometries, planeGeometry, roundedBoxGeometry, sphereGeometry, type Geometry } from '../../../lib/geometry';
import { BED, CURB, LAMP, POOL, WALL } from './layout';

/** 재질 칸: 꼭짓점 색의 w로 넘어가 `pond.solid`가 무늬를 고른다 */
export const KIND = { wall: 0, stone: 2, soil: 3, wood: 4, bark: 5, lamp: 6 } as const;
/** 붙박이를 나누는 재질 (그림 한 벌에 메시 하나). 석등의 불은 돌과 함께 그린다 */
export type CourtyardPart = 'wall' | 'stone' | 'soil' | 'wood';
type Color = readonly [number, number, number];

const STONE: Color = [0.34, 0.36, 0.33];
const PALE: Color = [0.5, 0.53, 0.49];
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

/** 색인 없는 지오메트리를 다른 조각과 이을 수 있게 차례대로 색인을 단다 */
const indexed = (geometry: Geometry): Geometry => geometry.setIndex(Array.from({ length: geometry.vertexCount }, (_, i) => i));

/** 못 둘레의 바닥 (y = 0, 물 높이와 같다): 돌 테두리와 담 사이의 네모 넷. 비친 안뜰이 그 밑에 보이게 따로 그린다 (`groundMaterial.ts`) */
export function groundGeometry(): Geometry {
  const outer = { minX: POOL.minX - CURB.width, maxX: POOL.maxX + CURB.width, minZ: POOL.minZ - CURB.width, maxZ: POOL.maxZ + CURB.width };
  const quad = (x0: number, x1: number, z0: number, z1: number) => planeGeometry({ width: x1 - x0, height: z1 - z0 }).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const merged = mergeGeometries([
    quad(WALL.minX, WALL.maxX, WALL.minZ, outer.minZ),
    quad(WALL.minX, WALL.maxX, outer.maxZ, WALL.maxZ),
    quad(WALL.minX, outer.minX, outer.minZ, outer.maxZ),
    quad(outer.maxX, WALL.maxX, outer.minZ, outer.maxZ),
  ]);
  merged.label = 'courtyard ground';
  return merged;
}

/** 못 둘레의 붙박이를 재질별 지오메트리로: 담·갓돌, 돌 테두리, 화단, 나무 문, 석등, 긴 의자, 화분 */
export function courtyardGeometry(): Record<CourtyardPart, Geometry> {
  const parts: Record<CourtyardPart, Geometry[]> = { wall: [], stone: [], soil: [], wood: [] };
  const pile = (kind: number) => parts[kind === KIND.wall ? 'wall' : kind === KIND.soil ? 'soil' : kind === KIND.wood ? 'wood' : 'stone'];
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, kind: number, color: Color) => {
    const size = { width: x1 - x0, height: y1 - y0, depth: z1 - z0 };
    // 돌과 나무는 모서리가 닳아 둥글다 (칼 같은 모서리는 빛을 받지 못해 종이처럼 보인다)
    const worn = kind === KIND.stone ? 0.022 : kind === KIND.wood ? 0.01 : 0;
    const solid = worn > 0 ? indexed(roundedBoxGeometry({ ...size, segments: 2, radius: Math.min(worn, Math.min(size.width, size.height, size.depth) * 0.35) })) : boxGeometry(size);
    pile(kind).push(paint(solid.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), kind, color));
  };
  const drum = (x: number, y0: number, y1: number, z: number, bottom: number, top: number, sides: number, color: Color, turn = 0, kind: number = KIND.stone) => {
    pile(kind).push(paint(cylinderGeometry({ radiusTop: top, radiusBottom: bottom, height: y1 - y0, radialSegments: sides }).rotateY(turn).translate(x, (y0 + y1) / 2, z), kind, color));
  };
  /** 네모 둘레에 폭 `w`의 띠를 두른다 (안쪽 네모가 주어진다) */
  const ring = (r: { minX: number; maxX: number; minZ: number; maxZ: number }, w: number, y0: number, y1: number, kind: number, color: Color) => {
    box(r.minX - w, r.maxX + w, y0, y1, r.minZ - w, r.minZ, kind, color);
    box(r.minX - w, r.maxX + w, y0, y1, r.maxZ, r.maxZ + w, kind, color);
    box(r.minX - w, r.minX, y0, y1, r.minZ, r.maxZ, kind, color);
    box(r.maxX, r.maxX + w, y0, y1, r.minZ, r.maxZ, kind, color);
  };

  const W = WALL;
  ring(W, 0.3, 0, W.height, KIND.wall, [0.74, 0.78, 0.74]);
  // 갓돌은 담보다 조금 나온다
  ring({ minX: W.minX + 0.08, maxX: W.maxX - 0.08, minZ: W.minZ + 0.08, maxZ: W.maxZ - 0.08 }, 0.46, W.height, W.height + 0.14, KIND.stone, STONE);
  ring(POOL, CURB.width, 0, CURB.height, KIND.stone, PALE);
  // 화단: 뒤와 양옆, 앞쪽은 오른쪽 구석만
  const bed = (x0: number, x1: number, z0: number, z1: number) => {
    box(x0, x1, 0, BED.soil, z0, z1, KIND.soil, [0.07, 0.06, 0.035]);
    const t = 0.13;
    for (const [a, b, c, d] of [[x0 - t, x1 + t, z0 - t, z0], [x0 - t, x1 + t, z1, z1 + t], [x0 - t, x0, z0, z1], [x1, x1 + t, z0, z1]]) box(a, b, 0, BED.rim, c, d, KIND.stone, PALE);
  };
  const d = BED.depth;
  bed(W.minX, W.maxX, W.minZ, W.minZ + d);
  bed(W.minX, W.minX + d, W.minZ + d + 0.4, 3.9);
  bed(W.maxX - d, W.maxX, W.minZ + d + 0.4, 2.2);
  bed(5.4, W.maxX, 4.9, W.maxZ);

  // 나무 문: 앞쪽 담 가운데. 문틀, 널빤지 두 짝, 처마, 디딤돌
  const z = W.maxZ;
  for (const s of [-1, 1]) {
    box(s * 1.05 - 0.11, s * 1.05 + 0.11, 0, 2.75, z - 0.2, z, KIND.wood, WOOD);
    for (let i = 0; i < 4; i++) {
      const x = s * (0.12 + i * 0.235);
      box(x - 0.11, x + 0.11, 0.16, 2.5, z - 0.08, z, KIND.wood, [0.26 + 0.02 * (i % 2), 0.145, 0.075]);
    }
    box(s * 0.5 - 0.47, s * 0.5 + 0.47, 0.6, 0.72, z - 0.11, z - 0.08, KIND.wood, WOOD);
    box(s * 0.5 - 0.47, s * 0.5 + 0.47, 1.9, 2.02, z - 0.11, z - 0.08, KIND.wood, WOOD);
  }
  box(-1.3, 1.3, 2.55, 2.75, z - 0.22, z, KIND.wood, WOOD);
  box(-1.65, 1.65, 2.95, 3.05, z - 0.8, z, KIND.wood, [0.13, 0.08, 0.05]);
  for (const s of [-1, 1]) box(s * 1.35 - 0.06, s * 1.35 + 0.06, 2.75, 2.95, z - 0.7, z, KIND.wood, WOOD);
  box(-1.25, 1.25, 0, 0.1, z - 0.75, z, KIND.stone, PALE);

  // 긴 의자: 문 오른쪽
  box(2.1, 4.3, 0.46, 0.54, 6.05, 6.55, KIND.wood, [0.25, 0.15, 0.085]);
  for (const x of [2.4, 4.0]) box(x - 0.09, x + 0.09, 0, 0.46, 6.1, 6.5, KIND.stone, STONE);

  // 석등: 못의 왼쪽 앞 모서리
  const [lx, ly, lz] = LAMP;
  const q = Math.PI / 4;
  drum(lx, 0, 0.22, lz, 0.36, 0.32, 6, STONE);
  drum(lx, 0.22, 0.72, lz, 0.13, 0.11, 10, STONE);
  drum(lx, 0.72, 0.82, lz, 0.2, 0.32, 6, STONE);
  drum(lx, 0.83, 1.13, lz, 0.17, 0.17, 4, [1, 0.62, 0.28], q, KIND.lamp);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(lx + sx * 0.16 - 0.035, lx + sx * 0.16 + 0.035, 0.82, ly + 0.16, lz + sz * 0.16 - 0.035, lz + sz * 0.16 + 0.035, KIND.stone, STONE);
  drum(lx, 1.14, 1.4, lz, 0.5, 0.1, 4, STONE, q);
  parts.stone.push(paint(sphereGeometry({ radius: 0.09, widthSegments: 12, heightSegments: 8 }).translate(lx, 1.46, lz), KIND.stone, STONE));

  // 문 양쪽 화분
  for (const s of [-1, 1]) drum(s * 1.75, 0, 0.52, 6.45, 0.2, 0.29, 20, [0.2, 0.22, 0.22]);

  return Object.fromEntries(
    Object.entries(parts).map(([name, list]) => {
      const merged = mergeGeometries(list);
      merged.label = `courtyard ${name}`;
      return [name, merged];
    }),
  ) as Record<CourtyardPart, Geometry>;
}
