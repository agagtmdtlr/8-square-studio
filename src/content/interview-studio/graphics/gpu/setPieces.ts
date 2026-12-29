import { clayBall, clayBox, clayLeaf, clayRoll, clayTurned, cutBelow, rod, rugCoil, sleepingCat } from '../../../../lib/clay';
import { boxGeometry, Geometry, GeometryAttribute, mergeGeometries, planeGeometry } from '../../../../lib/geometry';
import { linearHex } from '../../../../lib/math';
import { createRandom } from '../../../../lib/math/random';
import { FLOOR_LAMP, PAPER, paperLine, ROOM } from '../../layout';

/**
 * 배경에 놓는 것의 모양 (docs/content/interviewStudio.md "배경"). 색을 꼭짓점에 칠해 한 덩어리로 합친다: 배경 하나가 몇 번 만에 그려진다.
 * 자리는 모두 스튜디오 좌표다 (인물이 원점, 뒤가 -Z, 옆이 -X). GPU와 DOM을 모른다.
 */

/** 뒤와 옆을 막은 벽의 안쪽 면 */
export const WALL = { back: PAPER.back, side: PAPER.side, right: PAPER.right, front: PAPER.front, height: PAPER.height } as const;

const WOOD = 0x8a5a3c;
const DARK_WOOD = 0x5f3d2a;
const CREAM = 0xf0e2c8;
const LEAF = [0x5b7a50, 0x6b8757, 0x4a6749] as const;
const POT = 0xa8674c;
const BOOKS = [0x96503f, 0xb98c4a, 0x5a7169, 0x47566b, 0xcdbb98, 0x73525f, 0x87704f, 0x68714f] as const;

/** 한 색으로 칠한다 (sRGB 16진) */
export function painted(geometry: Geometry, hex: number, shade = 1): Geometry {
  const [r, g, b] = linearHex(hex);
  const color = new Float32Array(geometry.vertexCount * 3);
  for (let i = 0; i < color.length; i += 3) {
    color[i] = r * shade;
    color[i + 1] = g * shade;
    color[i + 2] = b * shade;
  }
  return geometry.setAttribute('color', new GeometryAttribute(color, 3));
}

const box = (hex: number, w: number, h: number, d: number, x: number, y: number, z: number, seed = 1, radius = 0.012) => painted(clayBox(w, h, d, radius, seed, 0.002).translate(x, y, z), hex);
const mirrored = (make: (side: number) => Geometry): Geometry => mergeGeometries([make(-1), make(1)]);

/** 종이 뒤에 서는 두 벽. `opening`이 있으면 창 자리를 비운다 */
interface Opening {
  readonly from: number;
  readonly to: number;
  readonly low: number;
  readonly high: number;
}
/** 창가 방의 창: 옆벽(z)과 뒷벽(x) */
export const WINDOWS = {
  side: { from: 0.02, to: 1.22, low: 0.88, high: 2.12 },
  back: { from: -1.5, to: -0.5, low: 0.88, high: 2.12 },
} as const satisfies Record<string, Opening>;

const THICK = 0.07;

/** 벽 하나 (벽 좌표 x·y, 앞이 +Z, 면이 z = 0). 창 자리를 비우면 네 조각이다 */
function wallPiece(from: number, to: number, opening?: Opening): Geometry {
  const piece = (a: number, b: number, low: number, high: number, seed: number) => clayBox(b - a, high - low, THICK, 0.006, seed, 0.004, 0.5).translate((a + b) / 2, (low + high) / 2, -THICK / 2);
  if (!opening) return piece(from, to, 0, WALL.height, 401);
  return mergeGeometries([
    piece(from, opening.from, 0, WALL.height, 402),
    piece(opening.to, to, 0, WALL.height, 403),
    piece(opening.from, opening.to, 0, opening.low, 404),
    piece(opening.from, opening.to, opening.high, WALL.height, 405),
  ]);
}

/** 벽 좌표 → 뒷벽 / 옆벽 */
const onBack = (g: Geometry): Geometry => g.translate(0, 0, WALL.back);
const onSide = (g: Geometry): Geometry => g.rotateY(Math.PI / 2).translate(WALL.side, 0, 0);
/** 옆벽의 벽 좌표 x는 -z다 */
const sideOpening = ({ from, to, low, high }: Opening): Opening => ({ from: -to, to: -from, low, high });

export function walls(windows: boolean): Geometry {
  return mergeGeometries([
    onBack(wallPiece(WALL.side - THICK, WALL.right, windows ? WINDOWS.back : undefined)),
    onSide(wallPiece(-WALL.front, -WALL.back, windows ? sideOpening(WINDOWS.side) : undefined)),
  ]);
}

/** 바닥 몰딩 */
function skirting(hex: number): Geometry {
  return mergeGeometries([
    box(hex, WALL.right - WALL.side, 0.12, 0.03, (WALL.right + WALL.side) / 2, 0.06, WALL.back + 0.015, 410),
    box(hex, 0.03, 0.12, WALL.front - WALL.back, WALL.side + 0.015, 0.06, (WALL.front + WALL.back) / 2, 411),
  ]);
}

/** 두 색 가락을 번갈아 감은 깔개 */
function rug(radius: number, a: number, b: number, stretch: number): Geometry {
  const pitch = 0.05;
  const coil = (arm: number, hex: number) => painted(rugCoil(arm, radius / (pitch * 2), pitch, 420 + arm).scale(stretch, 0.5, 1).translate(0, 0.012, 0), hex);
  return mergeGeometries([coil(0, a), coil(1, b)]);
}

function pottedPlant(x: number, y: number, z: number, size: number, leaves: number, seed: number, pot: number = POT): Geometry {
  const random = createRandom(seed);
  const parts = [
    painted(clayTurned([[0, 0], [0.1, 0], [0.13, 0.19], [0.145, 0.2], [0.14, 0.225], [0.115, 0.22], [0.11, 0.18], [0, 0.18]], seed), pot),
  ];
  for (let i = 0; i < leaves; i++) {
    const turn = (i / leaves) * Math.PI * 2 + random() * 0.5;
    const tilt = 0.12 + (i % 3) * 0.26 + random() * 0.15;
    const long = 0.3 + random() * 0.16;
    parts.push(painted(clayLeaf(long, 0.13 + random() * 0.05, -0.45, seed + i).rotateX(tilt).rotateY(turn).translate(Math.sin(turn) * 0.03, 0.19, Math.cos(turn) * 0.03), LEAF[i % LEAF.length]));
  }
  return mergeGeometries(parts).scale(size, size, size).translate(x, y, z);
}

/** 작은 그림: 언덕과 해. 벽 좌표로 빚고 앞이 +Z */
function picture(width: number, height: number, sky: number, hill: number, sun: number, seed: number): Geometry {
  const edge = 0.035;
  const bar = (w: number, h: number, x: number, y: number, k: number) => box(DARK_WOOD, w, h, 0.03, x, y, 0.015, seed + k, 0.01);
  return mergeGeometries([
    box(sky, width, height, 0.012, 0, 0, 0.006, seed),
    painted(cutBelow(clayBall(width * 0.34, [1, 0.62, 0.05], seed + 1, 0.002, 18).translate(-width * 0.14, -height * 0.42, 0.014), -height / 2), hill),
    painted(cutBelow(clayBall(width * 0.3, [1, 0.5, 0.05], seed + 2, 0.002, 18).translate(width * 0.18, -height * 0.44, 0.018), -height / 2), hill, 0.72),
    painted(clayBall(width * 0.1, [1, 1, 0.12], seed + 3, 0.001, 16).translate(width * 0.2, height * 0.2, 0.014), sun),
    bar(width + edge * 2, edge, 0, height / 2 + edge / 2, 4), bar(width + edge * 2, edge, 0, -height / 2 - edge / 2, 5),
    bar(edge, height, -width / 2 - edge / 2, 0, 6), bar(edge, height, width / 2 + edge / 2, 0, 7),
  ]);
}

/** 곁상: 둥근 상판과 가운데 다리 */
function sideTable(x: number, z: number, height: number, hex: number): Geometry {
  return painted(clayTurned([[0, 0], [0.14, 0], [0.15, 0.02], [0.03, 0.05], [0.026, height - 0.06], [0.05, height - 0.035], [0.2, height - 0.03], [0.21, height - 0.015], [0.2, height], [0, height]], 440).translate(x, 0, z), hex);
}

/** 찻잔과 받침. 밑이 원점 */
function teacup(hex: number, tea: number, seed: number): Geometry {
  return mergeGeometries([
    painted(clayTurned([[0, 0.004], [0.045, 0.004], [0.078, 0.014], [0.08, 0.02], [0.05, 0.013], [0, 0.012]], seed, 0.002), hex, 0.92),
    painted(clayTurned([[0, 0.014], [0.026, 0.014], [0.03, 0.022], [0.046, 0.045], [0.052, 0.082], [0.047, 0.084], [0.041, 0.05], [0, 0.03]], seed + 1, 0.002), hex),
    painted(clayRoll([[0.048, 0.07, 0], [0.078, 0.066, 0], [0.074, 0.038, 0], [0.043, 0.036, 0]], 0.0065, seed + 2), hex),
    painted(clayTurned([[0, 0.068], [0.046, 0.068]], seed + 3, 0), tea),
  ]);
}

function flatBooks(x: number, y: number, z: number, count: number, seed: number): Geometry {
  const random = createRandom(seed);
  let top = y;
  return mergeGeometries(Array.from({ length: count }, (_, i) => {
    const [w, h, d] = [0.24 - random() * 0.05, 0.028 + random() * 0.022, 0.17 - random() * 0.03];
    const book = painted(clayBox(w, h, d, 0.007, seed + i, 0.001).rotateY((random() - 0.5) * 0.5).translate(x, top + h / 2, z), BOOKS[(seed + i * 3) % BOOKS.length]);
    top += h;
    return book;
  }));
}

// ---------- 서재 ----------

/** 책장이 서는 자리 (뒷벽) */
const SHELF = { from: -1.2, to: 1.7, height: 2.3, depth: 0.3, columns: 4, rows: 6 } as const;

function bookcase(): Geometry {
  const { from, to, height, depth, columns, rows } = SHELF;
  const z = WALL.back + depth / 2;
  const [w, middle] = [to - from, (from + to) / 2];
  const parts = [box(DARK_WOOD, w, height, 0.03, middle, height / 2, WALL.back + 0.02, 450)];
  for (let c = 0; c <= columns; c++) parts.push(box(WOOD, 0.045, height, depth, from + (w * c) / columns, height / 2, z, 451 + c));
  for (let r = 0; r <= rows; r++) parts.push(box(WOOD, w + 0.05, 0.035, depth + 0.012, middle, 0.05 + ((height - 0.07) * r) / rows, z, 460 + r));
  return mergeGeometries(parts);
}

/** 꽂은 책 하나: 책등만 둥근 가벼운 상자 (수백 권이라 점토 상자로 빚지 않는다). 밑 가운데가 원점 */
function spine(w: number, h: number, d: number): Geometry {
  const g = boxGeometry({ width: w, height: h, depth: d, widthSegments: 4, heightSegments: 1, depthSegments: 1 });
  const p = g.attribute('position').array;
  for (let i = 0; i < p.length; i += 3) {
    const u = p[i] / (w / 2);
    if (p[i + 2] > 0) p[i + 2] -= 0.009 * u * u;
    p[i + 1] += h / 2;
  }
  return g.computeVertexNormals();
}

/** 책장에 꽂은 책과 사이사이의 작은 것 */
function shelved(): Geometry {
  const { from, to, height, depth, columns, rows } = SHELF;
  const random = createRandom(77);
  const [cell, step] = [(to - from) / columns, (height - 0.07) / rows];
  const front = WALL.back + depth - 0.02;
  const parts: Geometry[] = [];
  for (let c = 0; c < columns; c++)
    for (let r = 0; r < rows; r++) {
      const [left, right, floor] = [from + cell * c + 0.035, from + cell * (c + 1) - 0.035, 0.05 + step * r + 0.018];
      // 첫 칸은 카메라 1·6에서 머리 바로 뒤다. 화분을 두면 머리에서 잎이 돋은 것처럼 보인다
      const kind = c === 0 ? 0 : (c * 5 + r * 3) % 7;
      let x = left;
      const end = kind === 2 ? left + cell * 0.45 : kind === 4 ? left + cell * 0.6 : right - random() * 0.05;
      while (x < end - 0.03) {
        const [w, h, d] = [0.03 + random() * 0.028, step * (0.6 + random() * 0.24), 0.17 + random() * 0.04];
        parts.push(painted(spine(w, h, d).translate(x + w / 2, floor, front - d / 2), BOOKS[Math.floor(random() * BOOKS.length)], 0.6 + random() * 0.3));
        x += w + 0.002;
      }
      const spot = (x + right) / 2;
      if (kind === 2) parts.push(pottedPlant(spot, floor, front - 0.1, 0.55, 6, 600 + c * 9 + r, r % 2 ? CREAM : POT));
      if (kind === 4) parts.push(r % 2 ? flatBooks(spot, floor, front - 0.1, 3, 610 + c) : painted(clayTurned([[0, 0], [0.05, 0], [0.075, 0.07], [0.03, 0.14], [0.04, 0.17], [0.03, 0.17], [0, 0.1]], 620 + c).translate(spot, floor, front - 0.1), 0x6f9a94));
    }
  return mergeGeometries(parts);
}

/** 옆벽의 낮은 장: 문 둘과 손잡이 */
function sideboard(): Geometry {
  const [x, z, long, tall, deep] = [WALL.side + 0.21, 0.62, 1.3, 0.72, 0.36];
  const face = x + deep / 2;
  return mergeGeometries([
    box(WOOD, deep, tall - 0.1, long, x, 0.1 + (tall - 0.1) / 2, z, 470, 0.02),
    box(DARK_WOOD, deep + 0.04, 0.035, long + 0.05, x, tall, z, 471),
    mirrored((s) => box(WOOD, 0.015, tall - 0.22, long / 2 - 0.06, face + 0.004, 0.11 + (tall - 0.1) / 2, z + s * (long / 4), 472, 0.01)),
    mirrored((s) => painted(clayBall(0.018, [1, 1, 1], 474 + s, 0.001, 12).translate(face + 0.025, 0.44, z + s * 0.06), 0xd9a441)),
    ...[-1, 1].flatMap((a) => [-1, 1].map((b) => box(DARK_WOOD, 0.045, 0.12, 0.045, x + a * 0.13, 0.05, z + b * 0.57, 476))),
  ]);
}

export function studyStructure(): Geometry {
  return skirting(CREAM);
}

export function studyProps(): Geometry {
  const pictures = [picture(0.5, 0.36, 0xa9c6cc, 0x5f7f86, 0xf0cf5d, 490), picture(0.26, 0.32, 0xe6b7a4, 0x9a6f7f, 0xf3e3c6, 520)];
  const { x, z, low } = FLOOR_LAMP;
  return mergeGeometries([
    bookcase(),
    shelved(),
    sideboard(),
    onSide(pictures[0].translate(-0.42, 1.42, 0)), onSide(pictures[1].translate(-1.02, 1.5, 0)),
    flatBooks(WALL.side + 0.21, 0.738, 1.02, 4, 531),
    pottedPlant(WALL.side + 0.2, 0.738, 0.24, 0.9, 9, 540, CREAM),
    pottedPlant(-1.68, 0, -1.5, 1.6, 11, 560),
    painted(clayTurned([[0, 0], [0.15, 0], [0.155, 0.02], [0.03, 0.045], [0, 0.05]], 570).translate(x, 0, z), DARK_WOOD),
    painted(rod(0.013).scale(1, low + 0.12, 1).translate(x, 0, z), DARK_WOOD),
    rug(1.15, 0x8f5a48, 0xb98a68, 1.15),
    sideTable(-0.5, 0.42, 0.62, WOOD),
    flatBooks(-0.52, 0.62, 0.4, 3, 580),
    teacup(CREAM, 0x7a4a2a, 590).rotateY(0.6).translate(-0.4, 0.62, 0.54),
  ]);
}

/** 스탠드 갓: 위가 좁은 원통. 스스로 빛난다 */
export function lampShade(): Geometry {
  const { x, z, low, high } = FLOOR_LAMP;
  return clayTurned([[0.21, low], [0.215, low + 0.01], [0.14, high], [0.13, high], [0.2, low + 0.012], [0.21, low]], 571, 0.003).translate(x, 0, z);
}

// ---------- 창가 방 ----------

/** 창틀, 창살, 창턱 (벽 좌표) */
function windowFrame({ from, to, low, high }: Opening, sill: number, seed: number): Geometry {
  const [w, h, x, y] = [to - from, high - low, (from + to) / 2, (low + high) / 2];
  const bar = (bw: number, bh: number, bx: number, by: number, d = 0.05, bz = 0) => box(CREAM, bw, bh, d, bx, by, bz, seed, 0.012);
  return mergeGeometries([
    bar(w + 0.12, 0.06, x, high + 0.01, 0.06), bar(0.06, h + 0.04, from - 0.01, y, 0.06), bar(0.06, h + 0.04, to + 0.01, y, 0.06),
    bar(0.03, h, x, y, 0.03, -0.03), bar(w, 0.03, x, low + h * 0.62, 0.03, -0.03),
    bar(w + 0.2, 0.045, x, low - 0.02, sill, sill / 2 - 0.03),
  ]);
}

/** 창밖의 색 넷 (sRGB): 스스로 빛나는 재질이라 색마다 따로 그린다 */
export const VIEW_COLORS = { sky: 0xdcebee, cloud: 0xffffff, far: 0xa9c79a, near: 0x7fa674 } as const;
export type ViewLayer = keyof typeof VIEW_COLORS;

/** 창밖 그림판: 하늘 앞에 구름과 언덕 (벽 좌표) */
function outside({ from, to, low, high }: Opening, seed: number): Readonly<Record<ViewLayer, Geometry>> {
  const [w, h, x] = [to - from, high - low, (from + to) / 2];
  const flat = (r: number, sx: number, sy: number, px: number, py: number, front: number, k: number) => clayBall(r, [sx, sy, 0.03], seed + k, 0.004, 20).translate(px, py, front - THICK - 0.05);
  return {
    sky: planeGeometry({ width: w + 0.5, height: h + 0.4 }).translate(x, low + h / 2, -THICK - 0.05),
    cloud: mergeGeometries([flat(0.11, 1.5, 0.7, x - w * 0.2, low + h * 0.76, 0.012, 1), flat(0.08, 1.4, 0.8, x - w * 0.08, low + h * 0.79, 0.013, 2), flat(0.08, 1.9, 0.6, x + w * 0.3, low + h * 0.56, 0.012, 3)]),
    far: flat(0.5, 1.1, 0.55, x - w * 0.32, low + 0.02, 0.016, 4),
    near: mergeGeometries([flat(0.46, 1.2, 0.5, x + w * 0.38, low - 0.02, 0.024, 5), flat(0.12, 0.8, 1.2, x + w * 0.24, low + 0.26, 0.028, 6)]),
  };
}

export function views(): Readonly<Record<ViewLayer, Geometry>> {
  const [back, side] = [outside(WINDOWS.back, 700), outside(sideOpening(WINDOWS.side), 720)];
  const both = (layer: ViewLayer) => mergeGeometries([onBack(back[layer]), onSide(side[layer])]);
  return { sky: both('sky'), cloud: both('cloud'), far: both('far'), near: both('near') };
}

/** 묶어 늘어뜨린 커튼 한 폭: 위는 넓고 주름이 진다 (벽 좌표) */
function curtain(from: number, to: number, bottom: number, top: number, folds: number, seed: number): Geometry {
  const g = planeGeometry({ width: 1, height: 1, widthSegments: folds * 8, heightSegments: 14 });
  const p = g.attribute('position').array;
  const random = createRandom(seed);
  const phase = random() * 6;
  for (let i = 0; i < p.length; i += 3) {
    const [u, v] = [p[i] + 0.5, p[i + 1] + 0.5];
    const wave = Math.sin(u * folds * Math.PI * 2 + phase + Math.sin(v * 3 + phase) * 0.35);
    p[i] = from + (to - from) * u + Math.sin(v * 5 + phase) * 0.008;
    p[i + 1] = bottom + (top - bottom) * v + (v < 0.05 ? wave * 0.006 : 0);
    p[i + 2] = 0.1 + wave * (0.034 - 0.012 * v);
  }
  return g.computeVertexNormals();
}

/** 커튼은 빛이 비쳐 은은하게 빛난다 */
export function curtains(): Geometry {
  const pair = ({ from, to }: Opening, seed: number) => mergeGeometries([curtain(from - 0.3, from + 0.13, 0.12, 2.3, 4, seed), curtain(to - 0.13, to + 0.3, 0.12, 2.3, 4, seed + 1)]);
  return painted(mergeGeometries([onBack(pair(WINDOWS.back, 740)), onSide(pair(sideOpening(WINDOWS.side), 744))]), 0xf3e6d2);
}

export function windowStructure(): Geometry {
  const pole = ({ from, to }: Opening, seed: number) => mergeGeometries([
    painted(clayRoll([[from - 0.38, 2.32, 0.1], [(from + to) / 2, 2.325, 0.1], [to + 0.38, 2.32, 0.1]], 0.014, seed, 16), WOOD),
    mirrored((s) => painted(clayBall(0.03, [1, 1, 1], seed + 2 + s, 0.001, 14).translate(s < 0 ? from - 0.39 : to + 0.39, 2.32, 0.1), WOOD)),
  ]);
  const side = sideOpening(WINDOWS.side);
  return mergeGeometries([skirting(CREAM), onBack(windowFrame(WINDOWS.back, 0.2, 750)), onSide(windowFrame(side, 0.34, 755)), onBack(pole(WINDOWS.back, 760)), onSide(pole(side, 765))]);
}

export function windowProps(): Geometry {
  const cat = sleepingCat();
  const [cx, cy, cz] = [WALL.side + 0.17, WINDOWS.side.low + 0.004, 0.86];
  const pose = (g: Geometry) => g.scale(0.78, 0.78, 0.78).rotateY(Math.PI / 2).translate(cx, cy, cz);
  return mergeGeometries([
    painted(pose(cat.fur), 0xd98f4e), painted(pose(cat.cream), CREAM), painted(pose(cat.dark), 0x3a2a24),
    pottedPlant(WALL.side + 0.15, WINDOWS.side.low + 0.004, 0.27, 0.62, 8, 770, 0xc98a76),
    pottedPlant(-1.28, WINDOWS.back.low + 0.004, WALL.back + 0.09, 0.5, 7, 780, CREAM),
    pottedPlant(0.55, 0, -1.62, 1.8, 12, 790),
    onBack(picture(0.46, 0.36, 0xf0d9b8, 0x8fae84, 0xe9a23b, 800).translate(0.72, 1.55, 0)),
    // 털실 바구니
    painted(clayTurned([[0, 0], [0.17, 0], [0.21, 0.13], [0.2, 0.24], [0.185, 0.24], [0.19, 0.13], [0, 0.05]], 810).translate(-1.7, 0, -1.55), 0xc79a62),
    painted(clayRoll([[-1.82, 0.26, -1.55], [-1.7, 0.33, -1.6], [-1.56, 0.25, -1.5]], 0.075, 811), 0xc98a86), painted(clayRoll([[-1.72, 0.22, -1.66], [-1.66, 0.29, -1.5], [-1.74, 0.23, -1.42]], 0.07, 812), 0xe8d6b3),
    rug(1.05, 0xd9c4a2, 0xa9b89c, 1.2),
    sideTable(-0.5, 0.42, 0.62, WOOD),
    teacup(0xf6ead6, 0xa8652f, 820).rotateY(0.5).translate(-0.4, 0.62, 0.52),
    painted(clayTurned([[0, 0], [0.05, 0], [0.085, 0.04], [0.09, 0.08], [0.05, 0.125], [0.03, 0.13], [0, 0.15]], 830, 0.003).translate(-0.58, 0.62, 0.36), 0xc98a76),
    painted(clayRoll([[-0.5, 0.69, 0.36], [-0.455, 0.71, 0.37], [-0.43, 0.75, 0.38]], 0.013, 832), 0xc98a76),
    painted(clayBall(0.014, [1, 1, 1], 833, 0, 12).translate(-0.58, 0.782, 0.36), 0xc98a76),
  ]);
}

// ---------- 빈 스튜디오 ----------

const BRICK = { width: 0.36, height: 0.13, gap: 0.016, deep: 0.02 } as const;

/** 벽돌 벽: 가운데가 도톰한 벽돌을 엇갈려 쌓는다 (벽 좌표, 앞이 +Z). 벽돌마다 밝기가 조금씩 다르고, 색은 재질이 정한다 */
function bricks(from: number, to: number, height: number, seed: number): Geometry {
  const random = createRandom(seed);
  const [position, uv, color, index]: number[][] = [[], [], [], []];
  const us = [0, 0.045, 0.955, 1];
  const vs = [0, 0.13, 0.87, 1];
  for (let row = 0; row * (BRICK.height + BRICK.gap) < height; row++) {
    const y = row * (BRICK.height + BRICK.gap);
    for (let x = from - (row % 2 ? BRICK.width / 2 : 0); x < to; x += BRICK.width + BRICK.gap) {
      const [left, right] = [Math.max(from, x), Math.min(to, x + BRICK.width)];
      if (right - left < 0.05) continue;
      const first = position.length / 3;
      const [shade, warm, out] = [0.78 + random() * 0.38, 0.94 + random() * 0.12, BRICK.deep * (0.7 + random() * 0.7)];
      for (const v of vs)
        for (const u of us) {
          const edge = u === 0 || u === 1 || v === 0 || v === 1;
          position.push(left + (right - left) * u + (random() - 0.5) * 0.004, y + BRICK.height * v + (random() - 0.5) * 0.005, edge ? 0 : out);
          uv.push(u, v);
          color.push(shade * warm, shade, shade / warm);
        }
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
        const a = first + j * 4 + i;
        index.push(a, a + 1, a + 5, a, a + 5, a + 4);
      }
    }
  }
  const g = new Geometry('bricks').setAttribute('position', new Float32Array(position), 3).setAttribute('normal', new Float32Array(position.length), 3).setAttribute('uv', new Float32Array(uv), 2).setAttribute('color', new Float32Array(color), 3).setIndex(index);
  return g.computeVertexNormals();
}

/** 스튜디오의 진짜 벽에 붙는다 (방 좌표) */
export function brickWalls(): Geometry {
  return mergeGeometries([
    bricks(ROOM.side, 3.8, ROOM.height, 840).translate(0, 0, ROOM.back + 0.012),
    bricks(-ROOM.front, -ROOM.back, ROOM.height, 841).rotateY(Math.PI / 2).translate(ROOM.side + 0.012, 0, 0),
  ]);
}

/** 벽돌 사이의 줄눈: 벽 앞에 얇게 깐 판 */
export function mortar(): Geometry {
  const [w, d] = [ROOM.right - ROOM.side, ROOM.front - ROOM.back];
  return painted(mergeGeometries([
    planeGeometry({ width: w, height: ROOM.height }).translate((ROOM.right + ROOM.side) / 2, ROOM.height / 2, ROOM.back + 0.01),
    planeGeometry({ width: d, height: ROOM.height }).rotateY(Math.PI / 2).translate(ROOM.side + 0.01, ROOM.height / 2, (ROOM.front + ROOM.back) / 2),
  ]), 0x8f8274);
}

/** 상자, 사다리, 말아 둔 종이 */
export function bareProps(): Geometry {
  const crate = (x: number, y: number, z: number, turn: number, seed: number) => {
    const slat = (w: number, h: number, d: number, px: number, py: number, pz: number, k: number) => box(k % 2 ? 0xb98a5b : 0xa87a4d, w, h, d, px, py, pz, seed + k, 0.008);
    return mergeGeometries([
      box(0x7d5836, 0.44, 0.27, 0.32, 0, 0.15, 0, seed),
      ...[0, 1, 2].flatMap((i) => [slat(0.48, 0.08, 0.02, 0, 0.05 + i * 0.1, 0.17, i), slat(0.02, 0.08, 0.36, 0.23, 0.05 + i * 0.1, 0, i + 3), slat(0.02, 0.08, 0.36, -0.23, 0.05 + i * 0.1, 0, i + 6)]),
      slat(0.48, 0.02, 0.17, 0, 0.29, 0.09, 10), slat(0.48, 0.02, 0.17, 0, 0.29, -0.09, 11),
    ]).rotateY(turn).translate(x, y, z);
  };
  const roll = (x: number, z: number, lean: number, hex: number, seed: number) => mergeGeometries([
    painted(clayRoll([[0, 0.06, 0], [0, 1.2, 0], [0, 2.35, 0]], 0.06, seed, 18), hex),
    painted(rod(0.022).scale(1, 2.5, 1), 0xb98a5b),
  ]).rotateZ(lean).translate(x, 0, z);
  const ladder = mergeGeometries([
    mirrored((s) => box(0xc79a62, 0.05, 2.3, 0.045, s * 0.24, 1.15, 0, 860 + s)),
    ...[0, 1, 2, 3, 4, 5, 6].map((i) => box(0xb98a5b, 0.46, 0.04, 0.06, 0, 0.28 + i * 0.3, 0, 862 + i)),
  ]).rotateX(-0.2).translate(0.75, 0, -2.42);
  return mergeGeometries([
    crate(-2.2, 0, -1.45, 0.3, 870), crate(-2.17, 0.3, -1.48, -0.12, 880), crate(-1.95, 0, 0.75, 1.35, 890),
    roll(-2.55, -2.72, 0.12, 0xd98f86, 900), roll(-2.35, -2.76, 0.07, 0x8fae9a, 903), roll(-2.72, -2.6, 0.03, 0xe8cf9c, 906),
    ladder,
    painted(clayTurned([[0, 0], [0.04, 0], [0.043, 0.09], [0.036, 0.092], [0.034, 0.02], [0, 0.02]], 910, 0.002).translate(-2.08, 0.605, -1.4), 0xe2725b),
    pottedPlant(-1.95, 0.3, 0.72, 0.8, 8, 912),
  ]);
}

/** 촬영 장비: 붐 마이크, 꺼 둔 조명, 모래주머니, 바닥의 전선 */
export function bareGear(): Geometry {
  const [dark, steel] = [0x35322f, 0x8d8880];
  const tripod = (x: number, z: number, seed: number) => mergeGeometries([0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    return painted(clayRoll([[x, 0.42, z], [x + Math.sin(a) * 0.32, 0.015, z + Math.cos(a) * 0.32]], 0.013, seed + i), steel);
  }));
  const pole = (x: number, z: number, height: number) => painted(rod(0.015).scale(1, height, 1).translate(x, 0, z), steel);
  const cable = (points: readonly (readonly [number, number, number])[], hex: number, seed: number) => painted(clayRoll(points, 0.011, seed, points.length * 9, 8), hex);
  return mergeGeometries([
    // 붐: 옆에서 넘어와 머리 위에 마이크를 단다
    tripod(-1.45, -0.75, 920), pole(-1.45, -0.75, 2.12),
    painted(clayRoll([[-1.85, 2.03, -1.02], [-1.45, 2.12, -0.75], [-0.6, 2.2, -0.15], [0.02, 2.16, 0.32]], 0.013, 924, 30), dark),
    painted(clayRoll([[0.02, 2.14, 0.32], [0.03, 2.04, 0.33], [0.04, 1.92, 0.34]], 0.032, 926), 0x5a5550),
    painted(clayBall(0.075, [1.1, 1.3, 0.8], 928, 0.006).translate(-1.86, 1.95, -1.03), 0x9c5a48),
    // 꺼 둔 조명
    tripod(-1.5, -2.15, 930), pole(-1.5, -2.15, 1.85),
    mergeGeometries([box(dark, 0.66, 0.5, 0.16, 0, 0, -0.07, 934, 0.04), box(0xe9dfcc, 0.6, 0.44, 0.02, 0, 0, 0.02, 935)]).rotateX(0.18).rotateY(0.35).translate(-1.5, 1.95, -2.1),
    painted(clayBall(0.13, [1.3, 0.5, 0.8], 937, 0.008).translate(-1.46, 0.06, -1.95), 0x6a7f8a),
    cable([[-1.5, 0.012, -2.1], [-1.0, 0.012, -1.6], [-0.4, 0.012, -1.0], [-1.0, 0.012, -0.5], [-0.75, 0.012, 0.3], [-1.3, 0.012, 1.0], [-1.1, 0.012, 1.9]], dark, 940),
    cable([[-1.45, 0.012, -0.7], [-1.2, 0.012, -0.2], [-1.6, 0.012, 0.3], [-1.2, 0.012, 0.8], [-1.7, 0.012, 1.7]], 0xc06f4c, 942),
  ]);
}

// ---------- 검은 배경 ----------

/** 늘어뜨린 천: 종이가 지나는 줄을 따라 세로 주름을 잡는다 */
export function drape(): Geometry {
  const g = planeGeometry({ width: 1, height: 1, widthSegments: 260, heightSegments: 24 });
  const p = g.attribute('position').array;
  const tall = WALL.height + 0.1;
  const long = tall + 0.7;
  for (let i = 0; i < p.length; i += 3) {
    const t = 1 - (p[i] + 0.5);
    const [x, z, nx, nz] = paperLine(t);
    const at = (0.5 - p[i + 1]) * long;
    const fold = Math.sin(t * 150 + Math.sin(t * 23) * 2.2) * 0.6 + Math.sin(t * 61 + 1.3) * 0.4;
    // 바닥에 닿은 끝은 앞으로 깔리며 주름이 풀린다
    const floor = Math.max(0, at - tall + 0.1);
    const out = 0.05 + fold * 0.045 * (0.55 + 0.45 * Math.min(1, at / 1.2)) + floor;
    p[i] = x + nx * out;
    p[i + 1] = floor > 0 ? 0.02 + 0.08 * Math.exp(-floor * 14) + fold * 0.012 * Math.exp(-floor * 3) : tall - at + 0.02;
    p[i + 2] = z + nz * out;
  }
  return g.computeVertexNormals();
}
