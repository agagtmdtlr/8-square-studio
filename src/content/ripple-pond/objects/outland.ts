import type { Geometry } from '../../../lib/geometry';
import { createRandom } from '../../../lib/math/random';
import { KIND } from './courtyard';
import { Heap, lathe, noise, type V3 } from './heap';
import { KEY, WALL } from './layout';
import { LEAF_SHAPE, LeafPile } from './plants';

/** 담 너머의 풍경 (docs/content/ripplePond.md "하늘과 담 너머"). 담 위로 보이는 높이만 짓는다. GPU와 DOM에 의존하지 않는다 */
export interface Outland {
  /** 이웃 기와지붕과 탑 */
  readonly roofs: Geometry;
  readonly limbs: Geometry;
  /** 담 가까이의 나무와 대숲 */
  readonly leaves: Geometry;
  /** 비탈의 먼 숲. 물에는 거의 비치지 않아 뒤집어 그리지 않는다 */
  readonly woods: Geometry;
}

/** 이웃집: 지붕 가운데 자리, 용마루가 놓인 쪽(x이면 0, z이면 1), 용마루 높이, 반 길이와 반 폭 */
const HOUSES = [
  { x: 13.5, z: -21, turn: 0, ridge: 8.6, long: 6.5, half: 4.2 },
  { x: -19.5, z: -9, turn: 1, ridge: 8.2, long: 6, half: 4 },
  { x: 19.5, z: 6, turn: 1, ridge: 8.4, long: 6, half: 4.2 },
  { x: -5.5, z: 17, turn: 0, ridge: 8, long: 6.5, half: 4 },
] as const;
/** 안개 속의 탑 */
export const PAGODA = { x: -10, z: -50 } as const;

const TILE: V3 = [0.17, 0.185, 0.2];
const TIMBER: V3 = [0.2, 0.11, 0.075];
const PLASTER: V3 = [0.5, 0.49, 0.45];

const unit = (a: readonly number[]): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 담에서 바깥으로 떨어진 거리 */
export const outside = (x: number, z: number): number => Math.max(WALL.minX - x, x - WALL.maxX, WALL.minZ - z, z - WALL.maxZ);

type House = (typeof HOUSES)[number];
const placeOn = (h: House, along: number, y: number, across: number): V3 => (h.turn ? [h.x + across, y, h.z + along] : [h.x + along, y, h.z + across]);
/** 지붕의 높이: 처마로 갈수록 눕고, 네 귀가 들린다 */
const roofLine = (h: House, u: number, v: number): number => h.ridge - h.half * 0.62 * (1.28 * v - 0.28 * v * v) + 0.45 * Math.abs(u) ** 4 * v * v + 0.16 * u * u;
const tilesOn = (h: House): number => Math.round((h.long * 2) / 0.34);

/** 안뜰을 보는 처마의 기왓골 끝과, 처마가 향한 쪽 */
export function houseEaves(): { at: V3; out: [number, number] }[] {
  return HOUSES.flatMap((h) => {
    const s = (h.turn ? h.x : h.z) > 0 ? -1 : 1;
    const tiles = tilesOn(h);
    return Array.from({ length: tiles }, (_, i) => {
      const u = ((i + 0.5) / tiles) * 2 - 1;
      return { at: placeOn(h, u * h.long, roofLine(h, u, 1), s * (h.half + 0.03)), out: (h.turn ? [s, 0] : [0, s]) as [number, number] };
    });
  });
}

function house(heap: Heap, h: House): void {
  const place = (along: number, y: number, across: number): V3 => placeOn(h, along, y, across);
  const drop = h.half * 0.62;
  const line = (u: number, v: number) => roofLine(h, u, v);
  const tiles = tilesOn(h);
  const courses = Math.round((h.half * 1.18) / 0.36);
  const tile = [...TILE, KIND.wood];
  for (const s of [-1, 1]) {
    heap.net(tiles * 6, courses * 3, false, (i, v) => {
      const u = i * 2 - 1;
      // 둥근 수키와가 골을 사이에 두고 늘어서고, 아래 기와가 윗 기와 밑으로 들어간다
      const round = Math.max(0, Math.cos(i * tiles * Math.PI * 2)) ** 0.6 * 0.085;
      const lap = ((v * courses) % 1) * 0.035;
      const worn = 0.02 * noise(i * 90 + 9, v * 30 + 9, h.x + 40);
      const shade = 0.75 + 0.5 * noise(Math.floor(i * tiles) * 1.7 + 3, Math.floor(v * courses) * 1.3 + 3, h.z + 60);
      return { p: place(u * h.long, line(u, v) + round + lap + worn, s * v * h.half), n: h.turn ? [s * 0.4, 1, 0] : [0, 1, s * 0.4], c: [tile[0] * shade, tile[1] * shade, tile[2] * shade, tile[3]] };
    });
    // 처마 밑의 도리와 서까래 그늘
    heap.net(24, 1, false, (i, v) => {
      const u = i * 2 - 1;
      return { p: place(u * h.long, line(u, 1) + 0.02 - 0.24 * v, s * h.half * (1 - 0.01 * v)), n: h.turn ? [s, 0, 0] : [0, 0, s], c: [...TIMBER, KIND.wood] };
    });
    // 박공 벽
    heap.net(12, 6, false, (i, v) => {
      const a = i * 2 - 1;
      return { p: place(s * h.long * 0.9, h.ridge - 0.1 - drop * 1.1 * Math.abs(a) - v * 3.2, a * h.half * 0.92), n: h.turn ? [0, 0, s] : [s, 0, 0], c: [...PLASTER, KIND.wood] };
    });
    // 벽
    heap.net(20, 4, false, (i, v) => {
      const post = Math.abs(((i * 6 + 0.5) % 1) - 0.5) < 0.09;
      return { p: place((i * 2 - 1) * h.long * 0.9, h.ridge - drop - v * 3, s * h.half * 0.78), n: h.turn ? [s, 0, 0] : [0, 0, s], c: [...(post ? TIMBER : PLASTER), KIND.wood] };
    });
  }
  // 용마루: 켜켜이 쌓은 기와와 양 끝의 치미
  heap.net(60, 12, true, (i, v) => {
    const a = i * Math.PI * 2;
    const u = v * 2 - 1;
    const tall = 0.3 + 0.35 * Math.abs(u) ** 10;
    return { p: place(u * h.long * 1.01, line(u, 0) + 0.14 + Math.sin(a) * tall * (1 + 0.08 * Math.sin(a * 12)), Math.cos(a) * 0.16), n: h.turn ? [Math.cos(a), Math.sin(a), 0] : [0, Math.sin(a), Math.cos(a)], c: tile };
  });
}

/** 세 층 탑. 안개 속에 멀리 서 있어 윤곽이 보인다 */
function pagoda(heap: Heap): void {
  const { x, z } = PAGODA;
  const wood = [...TIMBER, KIND.wood];
  let y = 6;
  for (let tier = 0; tier < 4; tier++) {
    const wide = 4.3 - tier * 0.62;
    const tall = 2.7 - tier * 0.2;
    // 몸체: 기둥 사이에 불 켜진 창
    for (let side = 0; side < 4; side++) {
      const a = (side * Math.PI) / 2;
      const out = [Math.cos(a), Math.sin(a)];
      const at = (i: number, v: number, r: number): V3 => [x + out[0] * r - out[1] * (i * 2 - 1) * wide * 0.62, y + v * tall, z + out[1] * r + out[0] * (i * 2 - 1) * wide * 0.62];
      heap.net(12, 2, false, (i, v) => ({ p: at(i, v, wide * 0.62), n: [out[0], 0, out[1]], c: wood }));
      for (const c of [0.28, 0.5, 0.72]) heap.net(1, 1, false, (i, v) => ({ p: at(c + (i - 0.5) * 0.13, 0.22 + v * 0.45, wide * 0.62 + 0.03), n: [out[0], 0, out[1]], c: [1, 0.5, 0.2, KIND.lamp] }));
    }
    y += tall;
    // 지붕: 네모를 둘러 내려오며 귀가 들린다
    const eave = wide * 1.28;
    const top = wide * 0.5;
    const high = tier === 3 ? 2.3 : 1.35;
    heap.net(128, 12, true, (i, v) => {
      const a = i * Math.PI * 2;
      const square = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
      const corner = (square - 1) / (Math.SQRT2 - 1);
      const r = (tier === 3 ? 0.2 : top) + (eave - (tier === 3 ? 0.2 : top)) * v ** 0.9;
      const rib = 0.05 * Math.cos(i * 128 * Math.PI) * v;
      return { p: [x + Math.cos(a) * r * square, y + high * (1 - v) ** 1.5 + 0.75 * corner ** 3 * v ** 3 + rib, z + Math.sin(a) * r * square], n: [Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5], c: [...TILE, KIND.wood] };
    });
    heap.net(4, 1, true, (i, v) => {
      const a = i * Math.PI * 2 + Math.PI / 4;
      const r = eave * Math.SQRT2 * (1 - 0.35 * v);
      return { p: [x + Math.cos(a) * r, y + 0.72 * (1 - v) - 0.15 * v, z + Math.sin(a) * r], n: [0, -1, 0], c: wood };
    });
    y += high * 0.55;
  }
  lathe(heap, [x, z], [[0.3, y + 0.6], [0.34, y + 1.1], [0.12, y + 1.25], [0.3, y + 1.6], [0.1, y + 1.8], [0.24, y + 2.2], [0.08, y + 2.4], [0.18, y + 2.8], [0.05, y + 3], [0.02, y + 4.2]], 12, [...TILE, KIND.wood]);
}

export function outlandGeometry(seed = 23): Outland {
  const random = createRandom(seed);
  const spread = (k: number) => (random() * 2 - 1) * k;
  const ball = (): V3 => {
    const y = spread(1);
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  };
  const roofs = new Heap();
  for (const h of HOUSES) house(roofs, h);
  pagoda(roofs);

  const near = new LeafPile();
  const woods = new LeafPile();
  let leaves = near;
  const limbs = new Heap();
  const sun = unit([...KEY]);

  /** 가운데를 접은 잎 카드 하나. `open`은 하늘이 보이는 몫 */
  const card = (at: V3, along: V3, facing: V3, size: number, width: number, shape: number, open: number, hue: V3) => {
    // 카메라는 담보다 높이 오르지 못하므로 담에 가려지는 잎은 짓지 않는다
    if (at[1] < WALL.height - 0.3) return;
    const side = unit(cross(along, unit([facing[0] + spread(0.6), facing[1] + spread(0.6), facing[2] + spread(0.6)])));
    const key = Math.round(31 * Math.min(1, Math.max(0, 0.55 + 0.5 * (facing[0] * sun[0] + facing[1] * sun[1] + facing[2] * sun[2]))));
    const base = leaves.count;
    const fresh = 0.8 + random() * 0.4;
    for (let v = 0; v <= 1; v++) {
      for (let u = -1; u <= 1; u++) {
        const lift = Math.abs(u) * 0.14 * width - 0.2 * size * v;
        leaves.point(
          [at[0] + side[0] * u * width * 0.5 + along[0] * v * size + facing[0] * lift, at[1] + side[1] * u * width * 0.5 + along[1] * v * size + facing[1] * lift, at[2] + side[2] * u * width * 0.5 + along[2] * v * size + facing[2] * lift],
          [facing[0] - side[0] * u * 0.3, facing[1] - side[1] * u * 0.3, facing[2] - side[2] * u * 0.3],
          [hue[0] * fresh, hue[1] * fresh, hue[2] * fresh, open],
        );
        leaves.uv.push(shape * 4 + u + 1, v + key * 2);
      }
    }
    leaves.face(base, base + 1, base + 4, base, base + 4, base + 3, base + 1, base + 2, base + 5, base + 1, base + 5, base + 4);
  };
  const limb = (from: V3, to: V3, r0: number, r1: number, sides: number, lean: V3 = [0, 0, 0]) => {
    limbs.net(sides, 6, true, (u, t) => {
      const a = u * Math.PI * 2;
      const r = r0 + (r1 - r0) * t;
      const b = 4 * t * (1 - t);
      return { p: [from[0] + (to[0] - from[0]) * t + lean[0] * b + Math.cos(a) * r, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t + lean[2] * b + Math.sin(a) * r], n: [Math.cos(a), 0, Math.sin(a)], c: [0.17, 0.14, 0.1, KIND.bark] };
    });
  };

  const hues: V3[] = [[0.9, 0.95, 1], [1.3, 1.1, 0.8], [0.7, 0.88, 1.05], [1.15, 1.15, 0.75]];
  /** 넓은 머리의 나무: 크기가 다른 덩이 여럿이 층을 이룬다 */
  const broad = (x: number, y: number, z: number, tall: number, count: number, size: number) => {
    const hue = hues[Math.floor(random() * hues.length)];
    const wide = tall * (0.3 + random() * 0.08);
    const heart: V3 = [x, y + tall * 0.68, z];
    limb([x, y, z], [x + spread(0.4), y + tall * 0.85, z + spread(0.4)], tall * 0.028, 0.05, 9, [spread(0.4), 0, spread(0.4)]);
    const lobes = 10;
    for (let i = 0; i < lobes; i++) {
      const up = i / (lobes - 1);
      const a = i * 2.39996 + spread(0.4);
      const reach = wide * (1 - 0.75 * up ** 1.7) * (0.65 + random() * 0.4);
      const middle: V3 = [x + Math.cos(a) * reach * 0.75, y + tall * (0.44 + 0.5 * up) + spread(0.3), z + Math.sin(a) * reach * 0.75];
      limb([x, middle[1] - reach * 0.5, z], middle, tall * 0.011, 0.02, 5);
      const r = wide * (0.38 + random() * 0.18);
      for (let j = 0; j < count / lobes; j++) {
        const out = ball();
        const k = random() ** 0.45;
        const p: V3 = [middle[0] + out[0] * r * k, middle[1] + out[1] * r * 0.66 * k, middle[2] + out[2] * r * k];
        const q = unit([p[0] - heart[0], (p[1] - heart[1]) * 1.1, p[2] - heart[2]]);
        const facing = unit([q[0] + out[0] * 1.1, q[1] + out[1] * 1.1 + 0.3, q[2] + out[2] * 1.1]);
        card(p, unit([out[0] + spread(0.8), out[1] * 0.6 - 0.2 + spread(0.6), out[2] + spread(0.8)]), facing, size * (0.75 + random() * 0.5), size * 0.8, LEAF_SHAPE.sprig, Math.min(1, Math.max(0.25, 0.3 + 0.42 * k * k + 0.3 * facing[1])), hue);
      }
    }
  };
  /** 뾰족한 바늘잎나무: 층층이 처진 가지 */
  const conifer = (x: number, y: number, z: number, tall: number, count: number, size: number) => {
    limb([x, y, z], [x, y + tall * 0.97, z], tall * 0.018, 0.03, 7);
    for (let i = 0; i < count; i++) {
      const up = 0.2 + 0.8 * (i / count);
      const layer = up + 0.018 * Math.sin(up * 60);
      const a = i * 2.39996;
      const reach = tall * 0.19 * (1 - up) ** 0.8 * (0.35 + 0.65 * Math.sqrt(random())) * (0.8 + 0.25 * Math.sin(up * 60 + 1.5)) + 0.05;
      const out: V3 = [Math.cos(a), 0, Math.sin(a)];
      card([x + out[0] * reach, y + tall * layer - reach * 0.35, z + out[2] * reach], unit([out[0], -0.35, out[2]]), unit([out[0] * 0.7, 0.8, out[2] * 0.7]), size * (1.2 - 0.6 * up), size * 0.8, LEAF_SHAPE.sprig, 0.35 + 0.5 * (reach / (tall * 0.19)), [0.55, 0.72, 0.95]);
    }
  };
  /** 대나무: 마디진 줄기가 끝으로 휘고 잎이 늘어진다 */
  const bamboo = (x: number, z: number, tall: number) => {
    const a = random() * Math.PI * 2;
    const bow = 0.5 + random() * 1.1;
    const at = (t: number): V3 => [x + Math.cos(a) * bow * t ** 3, tall * t - 0.35 * bow * t ** 4, z + Math.sin(a) * bow * t ** 3];
    limbs.net(7, 44, true, (u, t) => {
      const p = at(t);
      const b = u * Math.PI * 2;
      const r = 0.045 * (1 - 0.92 * t) * (Math.round(t * 44) % 2 ? 1 : 1.16);
      return { p: [p[0] + Math.cos(b) * r, p[1], p[2] + Math.sin(b) * r], n: [Math.cos(b), 0, Math.sin(b)], c: [0.24, 0.38, 0.12, KIND.pebble] };
    });
    for (let i = 0; i < 160; i++) {
      const t = 0.36 + 0.58 * random();
      const p = at(t);
      const b = random() * Math.PI * 2;
      const reach = random() * 0.75 * (1.15 - t * 0.5);
      const out: V3 = [Math.cos(b), 0, Math.sin(b)];
      card([p[0] + out[0] * reach, p[1] + reach * 0.25 + spread(0.1), p[2] + out[2] * reach], unit([out[0] * 0.8, -0.55 - random() * 0.5, out[2] * 0.8]), unit([out[0] * 0.6, 0.8, out[2] * 0.6]), 0.4 + random() * 0.2, 0.12, LEAF_SHAPE.blade, 0.6 + 0.4 * random(), [1.45, 1.25, 0.8]);
    }
  };

  const clear = (x: number, z: number, room: number): boolean => {
    if (HOUSES.some((h) => Math.abs(x - h.x) < (h.turn ? h.half : h.long) + room && Math.abs(z - h.z) < (h.turn ? h.long : h.half) + room)) return false;
    // 못에서 탑이 보이는 길을 비운다
    const way = (z + 3) / (PAGODA.z + 3);
    return way < 0.15 || way > 1.15 || Math.abs(x - PAGODA.x * way) > 2.5 + 5 * way;
  };
  // 담 바로 뒤의 대숲: 왼쪽 앞과 오른쪽
  for (let i = 0; i < 34; i++) bamboo(WALL.minX - 1.9 - random() * 2.6, 0.5 + random() * 6.5, 6.6 + random() * 2.6);
  for (let i = 0; i < 34; i++) bamboo(WALL.maxX + 1.9 + random() * 2.6, -11 + random() * 7.5, 6.6 + random() * 2.6);
  // 담 가까이의 나무들
  for (const [x, z, tall] of [[6.2, -16.5, 9.5], [-15.5, -17.5, 11], [-12.5, -1.8, 9], [13.2, 0.4, 9.5], [6, 12.5, 9.5], [-13.5, 12, 10.5], [15, 15, 11]] as const) broad(x, 0, z, tall, 1500, 0.52);
  // 비탈을 따라 올라가는 숲
  leaves = woods;
  let planted = 0;
  for (let tries = 0; planted < 170 && tries < 1400; tries++) {
    const a = random() * Math.PI * 2;
    const r = 22 + 62 * random() ** 0.8;
    const x = Math.cos(a) * r;
    const z = -2.5 + Math.sin(a) * r;
    if (outside(x, z) < 8 || !clear(x, z, 3)) continue;
    const y = Math.max(0, r - 24) * 0.2;
    const size = 0.75 + r * 0.011;
    if (random() < 0.45) conifer(x, y, z, 11 + random() * 6, 210, size * 1.25);
    else broad(x, y, z, 8.5 + random() * 4.5, 230, size * 1.2);
    planted++;
  }
  return { roofs: roofs.geometry('outland roofs'), limbs: limbs.geometry('outland limbs'), leaves: near.build('outland leaves'), woods: woods.build('outland woods') };
}
