import type { Geometry } from '../../../lib/geometry';
import { createRandom } from '../../../lib/math/random';
import { KIND } from './courtyard';
import { Heap, noise, ramp, type V3 } from './heap';
import { BEDS, KEY, LAMP, TREES, WALL } from './layout';
import { floorRise } from './pavement';
import { soilHeight } from './soil';

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 잎은 잎 안의 자리(`uv`)도 쌓는다 */
export class LeafPile extends Heap {
  readonly uv: number[] = [];

  build(label: string): Geometry {
    return this.geometry(label).setAttribute('uv', new Float32Array(this.uv), 2);
  }
}

/** 식물 둘: 잎 카드(`pond.leaf`)와 줄기·가지(`pond.solid`의 껍질) */
export interface Plants {
  readonly leaves: Geometry;
  readonly limbs: Geometry;
  readonly cards: number;
}

/** 잎 모양 (셰이더 `uv.x`의 정수 몫): 갸름한 잎이 어긋난 가지, 좁고 긴 풀잎, 둥근 담쟁이, 사진 없이 모형으로 오린 넓은 잎 */
export const LEAF_SHAPE = { sprig: 0, blade: 1, ivy: 2, broad: 3 } as const;

/** 모양마다 [길이로 나눈 칸, 양옆을 드는 몫, 끝이 휘는 몫]. 평평한 네모로는 옆에서 종잇장으로 보인다 */
const BEND: Readonly<Record<number, readonly [number, number, number]>> = { [LEAF_SHAPE.sprig]: [2, 0.16, 0.2], [LEAF_SHAPE.blade]: [4, 0.2, 0.34], [LEAF_SHAPE.ivy]: [2, 0.16, 0.16] };

interface LeafSpot {
  readonly at: V3;
  readonly area: number;
  readonly base: number;
  readonly count: number;
}

/**
 * 잎이 잎을 가리는 그늘을 미리 구한다: 안뜰을 칸으로 나눠 칸마다 잎의 빽빽함을 쌓고, 잎마다 빛 쪽으로 걸으며 막힌 만큼 어둡게 한다.
 * 해 쪽(`KEY`)의 몫은 `uv.y`에 2씩 더해 32단계로, 하늘 여섯 쪽의 몫은 `color.w`에 곱한다.
 */
function shadeLeaves(uv: number[], color: number[], spots: readonly LeafSpot[]): void {
  const cell = 0.16;
  const min: V3 = [WALL.minX - 1, 0, WALL.minZ - 1];
  const size = [WALL.maxX + 1, 8, WALL.maxZ + 1].map((v, i) => Math.ceil((v - min[i]) / cell));
  const dense = new Float32Array(size[0] * size[1] * size[2]);
  const cellAt = (px: number, py: number, pz: number): number => {
    const x = Math.floor((px - min[0]) / cell);
    const y = Math.floor((py - min[1]) / cell);
    const z = Math.floor((pz - min[2]) / cell);
    return x < 0 || y < 0 || z < 0 || x >= size[0] || y >= size[1] || z >= size[2] ? -1 : x + size[0] * (y + size[1] * z);
  };
  for (const { at, area } of spots) {
    const i = cellAt(at[0], at[1], at[2]);
    if (i >= 0) dense[i] += area / cell ** 3;
  }
  const through = (at: V3, d: V3): number => {
    let thick = 0;
    for (let s = 0.14; s < 1.9; s += cell) {
      const i = cellAt(at[0] + d[0] * s, at[1] + d[1] * s, at[2] + d[2] * s);
      if (i >= 0) thick += dense[i] * cell;
    }
    return Math.exp(-0.16 * thick);
  };
  const sun = unit([...KEY]);
  const sky: V3[] = [[0, 1, 0], [0.8, 0.6, 0], [-0.8, 0.6, 0], [0, 0.6, 0.8], [0, 0.6, -0.8]];
  for (const { at, base, count } of spots) {
    const sunny = through(at, sun);
    const key = Math.round(sunny * 31);
    let open = sunny;
    for (const d of sky) open += through(at, d);
    open /= sky.length + 1;
    for (let i = base; i < base + count; i++) {
      uv[i * 2 + 1] += key * 2;
      color[i * 4 + 3] = Math.max(0.3, color[i * 4 + 3] * (0.45 + 0.75 * open));
    }
  }
}

/**
 * 안뜰의 식물. 나무 머리는 가지 끝마다 달린 잎 뭉치 여럿이고, 뭉치는 겉뿐 아니라 속까지 카드로 채운다 (속이 검게 비지 않게).
 * 카드마다 하늘이 보이는 몫(`color.w`)을 겉에서의 깊이로 미리 구한다.
 */
export function pondPlants(seed = 7): Plants {
  const random = createRandom(seed);
  const spread = (k: number) => (random() * 2 - 1) * k;
  const ball = (): V3 => {
    const y = spread(1);
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  };
  const leaves = new LeafPile();
  const limbs = new Heap();
  let cards = 0;
  const spots: LeafSpot[] = [];

  /** 밑동 `at`에서 `along`으로 자라는 카드. `facing`은 명암을 정하는 부드러운 법선, `open`은 하늘이 보이는 몫 */
  const card = (at: V3, along: V3, facing: V3, size: number, width: number, shape: number, open: number, tint: V3, fine = 0) => {
    const side = unit(cross(along, add(ball(), facing, 0.6)));
    // 잎이 눕는 쪽이 겉이 되게 카드의 앞면을 고른다
    let out = unit(cross(side, along));
    if (out[0] * facing[0] + out[1] * facing[1] + out[2] * facing[2] < 0) out = [-out[0], -out[1], -out[2]];
    const base = leaves.count;
    const [coarse, cup, droop] = BEND[shape];
    // 가까이 보이는 덤불은 더 잘게 나누고, 잎마다 물결치게 한다
    const rows = coarse + fine * 3;
    const half = 1 + fine;
    const wave = fine * 0.045 * size;
    const phase = fine ? random() * 6 : 0;
    // 잎 하나에 꼭짓점이 여럿이라 여기서는 배열을 새로 만들지 않고 바로 쌓는다
    const { position, normal, uv, color } = leaves;
    for (let i = 0; i <= rows; i++) {
      const v = i / rows;
      for (let h = -half; h <= half; h++) {
        const u = h / half;
        // 가운데가 골이 되게 양옆을 들고, 끝으로 갈수록 뒤로 휜다
        const lift = Math.abs(u) * cup * width - droop * size * v * v + wave * Math.sin(v * 9 + phase + u * 2.6) * Math.abs(u);
        const wide = u * width * 0.5;
        const nx = out[0] - side[0] * u * cup * 2 + along[0] * 2 * droop * v;
        const ny = out[1] - side[1] * u * cup * 2 + along[1] * 2 * droop * v;
        const nz = out[2] - side[2] * u * cup * 2 + along[2] * 2 * droop * v;
        const l = Math.hypot(nx, ny, nz);
        position.push(at[0] + side[0] * wide + along[0] * v * size + out[0] * lift, at[1] + side[1] * wide + along[1] * v * size + out[1] * lift, at[2] + side[2] * wide + along[2] * v * size + out[2] * lift);
        // 카드의 굽은 법선과 덩이의 둥근 법선을 섞는다
        normal.push(nx / l + facing[0] * 1.1, ny / l + facing[1] * 1.1, nz / l + facing[2] * 1.1);
        uv.push(shape * 4 + u + 1, v);
        color.push(tint[0], tint[1], tint[2], open);
      }
      if (i === rows) break;
      const row = half * 2 + 1;
      for (let j = 0; j < row - 1; j++) {
        const a = base + i * row + j;
        leaves.index.push(a, a + 1, a + row + 1, a, a + row + 1, a + row);
      }
    }
    spots.push({ at: add(at, along, size * 0.5), area: size * width, base, count: leaves.count - base });
    cards++;
  };

  /** 굵기가 줄어드는 휜 가지 */
  const limb = (from: V3, bend: V3, to: V3, r0: number, r1: number, sides: number, rings: number) => {
    limbs.net(sides, rings, true, (u, t) => {
      const s = 1 - t;
      const p = add(add([from[0] * s * s, from[1] * s * s, from[2] * s * s], bend, 2 * s * t), to, t * t);
      const dir = unit(add(add([0, 0, 0], add(bend, from, -1), s), add(to, bend, -1), t));
      const x = unit(cross(dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      const z = cross(x, dir);
      const a = u * Math.PI * 2;
      const n = add(add([0, 0, 0], x, Math.cos(a)), z, Math.sin(a));
      const r = r0 + (r1 - r0) * t;
      const ridge = r0 > 0.03 ? 1 + 0.09 * Math.sin(3 * a + t * 4) + 0.3 * (noise(Math.cos(a) * 2 + from[0] + 20, Math.sin(a) * 2 + 20, t * 9) - 0.5) : 1;
      return { p: add(p, n, r * ridge), n, c: [0.17, 0.14, 0.1, KIND.bark] };
    });
  };

  /**
   * 줄기: 갈라진 껍질의 골과 마디, 사방으로 뻗어 흙에 묻히는 뿌리까지 한 그물로 짓는다.
   * 껍질 골은 세로로 길게 이어지다 끊기고, 밑동은 뿌리 쪽으로만 벌어진다.
   */
  const trunk = (from: V3, bend: V3, to: V3, r0: number, r1: number, seed: number) => {
    const roots = Array.from({ length: 6 }, (_, i) => ({ a: (i / 6) * Math.PI * 2 + spread(0.35), long: 0.26 + random() * 0.34 }));
    const knots = Array.from({ length: 4 }, () => ({ a: random() * Math.PI * 2, t: 0.25 + random() * 0.65, r: 0.1 + random() * 0.1 }));
    const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    limbs.net(44, 54, true, (u, v) => {
      // 밑동일수록 촘촘히 나눈다
      const t = v ** 1.5;
      const s = 1 - t;
      const p = add(add([from[0] * s * s, from[1] * s * s, from[2] * s * s], bend, 2 * s * t), to, t * t);
      const a = u * Math.PI * 2;
      const n: V3 = [Math.cos(a), 0, Math.sin(a)];
      const q = a + t * 0.7;
      const groove = noise(Math.cos(q) * 3.4 + seed * 7 + 20, Math.sin(q) * 3.4 + 20, p[1] * 1.3);
      const fine = noise(Math.cos(q) * 9 + seed + 20, Math.sin(q) * 9 + 20, p[1] * 5);
      let r = (r0 + (r1 - r0) * t) * (1 + 0.1 * Math.sin(3 * a + t * 4)) + 0.05 * (groove - 0.5) * (r0 / 0.2) + 0.022 * (fine - 0.5);
      for (const k of knots) {
        const d = Math.hypot(turn(a - k.a) * r0, (t - k.t) * (to[1] - from[1]));
        // 가지가 떨어진 옹이: 둘레가 솟고 가운데가 꺼진다
        r += 0.035 * ramp(k.r, k.r * 0.45, d) - 0.045 * ramp(k.r * 0.45, 0, d);
      }
      const up = p[1] - from[1];
      let flare = 0.05 * Math.exp(-up * 6);
      for (const root of roots) flare = Math.max(flare, root.long * Math.exp(-((turn(a - root.a) / 0.27) ** 2)) * Math.exp(-up * 8.5));
      r += flare;
      // 뻗은 뿌리는 흙의 굴곡을 타고 내려간다
      const x = p[0] + n[0] * r;
      const z = p[2] + n[2] * r;
      const sink = flare > 0.06 ? soilHeight(x, z) - soilHeight(from[0], from[2]) : 0;
      const shade = 0.75 + 0.5 * groove;
      return { p: [x, p[1] + sink * ramp(0.4, 0, up), z], n, c: [0.17 * shade, 0.14 * shade, 0.1 * shade, KIND.bark] };
    });
  };

  /** 잎 뭉치: 공 모양 속까지 채운다. `heart`는 큰 덩이(머리)의 가운데와 반지름으로, 덩이 안쪽일수록 어둡다 */
  const puff = (at: V3, r: number, count: number, size: number, hue: V3, heart?: { at: V3; r: V3 }, floor = -Infinity, fine = 0) => {
    for (let i = 0; i < count; i++) {
      const out = ball();
      const k = random() ** 0.5;
      const p = add(at, [out[0] * r * k, out[1] * r * 0.78 * k, out[2] * r * k]);
      if (p[1] < floor) p[1] = floor + random() * 0.1;
      let facing = unit(add(out, [0, 0.35, 0]));
      let depth = k;
      if (heart) {
        const q: V3 = [(p[0] - heart.at[0]) / heart.r[0], (p[1] - heart.at[1]) / heart.r[1], (p[2] - heart.at[2]) / heart.r[2]];
        depth = 0.45 * k + 0.55 * Math.min(1, Math.hypot(...q));
        facing = unit(add(unit(q), out, 0.9));
      }
      const open = Math.min(1, 0.3 + 0.5 * depth * depth + 0.22 * facing[1] + spread(0.05));
      const fresh = 0.8 + random() * 0.45;
      const along = unit(add(add(out, ball(), 0.75), [0, -0.18, 0]));
      card(p, along, facing, size * (0.75 + random() * 0.5), size * 0.8, LEAF_SHAPE.sprig, Math.max(0.24, open), [hue[0] * fresh, hue[1] * fresh, hue[2] * fresh], fine);
    }
  };

  const hues: V3[] = [[1, 1, 1], [1.5, 1.15, 0.8], [0.8, 0.95, 1.1], [1.25, 1.2, 0.7]];
  TREES.forEach((tree, n) => {
    const foot: V3 = [tree.x, soilHeight(tree.x, tree.z) - 0.06, tree.z];
    const fork: V3 = [tree.x + spread(0.25), tree.crown - tree.tall * 0.75, tree.z + spread(0.2)];
    const top: V3 = [tree.x + spread(0.3), tree.crown + tree.tall * 0.45, tree.z + spread(0.2)];
    const girth = 0.075 * tree.radius;
    trunk(foot, add([(foot[0] + fork[0]) / 2, (foot[1] + fork[1]) / 2, (foot[2] + fork[2]) / 2], [spread(0.3), 0, spread(0.2)]), fork, girth * 1.5, girth, n);
    limb(fork, add(fork, [spread(0.2), 0.8, spread(0.2)]), top, girth, 0.03, 12, 12);
    const heart = { at: [tree.x, tree.crown, tree.z] as V3, r: [tree.radius, tree.tall, tree.radius] as V3 };
    const hue = hues[n % hues.length];
    // 머리는 공이 아니라 크기가 다른 덩이 여럿이 층을 이룬 모양이다: 위로 갈수록 좁고, 아래 덩이는 옆으로 뻗어 처진다
    const lobes = 9;
    for (let i = 0; i < lobes; i++) {
      const up = i / (lobes - 1);
      const a = i * 2.39996 + n * 1.7 + spread(0.35);
      const wide = (1.02 - 0.72 * up ** 1.6) * (0.72 + random() * 0.4);
      const middle: V3 = [
        tree.x + Math.cos(a) * tree.radius * wide * 0.72,
        tree.crown + (up * 1.75 - 0.72) * tree.tall * 0.78 + spread(0.18),
        tree.z + Math.sin(a) * tree.radius * wide * 0.72,
      ];
      const t = Math.max(0.03, Math.min(0.92, (middle[1] - fork[1] - 0.45) / (top[1] - fork[1])));
      const root = add(add([0, 0, 0], fork, 1 - t), top, t);
      const elbow = add(add([0, 0, 0], root, 0.5), middle, 0.5);
      elbow[1] += 0.22;
      limb(root, elbow, middle, girth * 0.5, girth * 0.16, 9, 9);
      const big = tree.radius * (0.4 + random() * 0.16);
      const around = 6;
      for (let j = 0; j < around; j++) {
        const out = ball();
        const tip = add(middle, [out[0], out[1] * 0.55 + 0.1, out[2]], big * (j === 0 ? 0.1 : 0.8));
        limb(middle, add(add([0, 0, 0], middle, 0.5), tip, 0.5), tip, girth * 0.15, 0.008, 5, 4);
        puff(tip, big * (0.54 + random() * 0.18), 84, 0.27, hue, heart);
      }
    }
  });

  /** 땅에 누운 마른 잎 하나: 담쟁이 잎 사진을 갈색으로 물들여 눕힌다 */
  const fallen = (x: number, z: number, heightAt: (x: number, z: number) => number) => {
    const a = random() * Math.PI * 2;
    const dry = random();
    const fade = 0.55 + random() * 0.7;
    const size = 0.06 + random() * 0.07;
    const tint: V3 = [(1.5 + 1.1 * dry) * fade, (0.62 - 0.2 * dry) * fade, 0.5 * fade];
    card([x, heightAt(x, z) + 0.008, z], unit([Math.cos(a), 0.05 + random() * 0.2, Math.sin(a)]), unit([spread(0.25), 1, spread(0.25)]), size, size, LEAF_SHAPE.ivy, 0.85, tint);
  };

  /** 넓은 잎이 밑동에서 돌려 난 풀 (비비추). 잎마다 오목하고 잎맥 사이가 부풀며 끝이 처진다 */
  const hosta = (x: number, z: number, r: number, floor: number, hue: V3) => {
    const count = 20 + Math.floor(random() * 10);
    for (let i = 0; i < count; i++) {
      const ring = i / count;
      const a = i * 2.39996 + spread(0.25);
      const out: V3 = [Math.cos(a), 0, Math.sin(a)];
      const side: V3 = [-out[2], 0, out[0]];
      const size = r * (0.75 + 0.35 * random()) * (0.75 + 0.35 * ring);
      const wide = size * (0.3 + 0.06 * random());
      const stalk = r * (0.35 + 0.55 * ring);
      const rise = r * (1.05 - 0.75 * ring);
      const from: V3 = [x + out[0] * 0.03, floor - 0.02, z + out[2] * 0.03];
      const neck: V3 = [x + out[0] * stalk * 0.7, floor + rise, z + out[2] * stalk * 0.7];
      limb(from, [from[0] + out[0] * 0.02, floor + rise * 0.7, from[2] + out[2] * 0.02], neck, 0.009, 0.006, 5, 4);
      const climb = 0.55 - 0.6 * ring;
      const fresh = 0.75 + random() * 0.4;
      const base = leaves.count;
      const first = leaves.index.length;
      const rows = 10;
      const cols = 8;
      for (let j = 0; j <= rows; j++) {
        const v = j / rows;
        const w = wide * Math.sin(Math.PI * Math.min(1, v * 0.97 + 0.03) ** 0.62) ** 0.85 + 0.002;
        for (let k = 0; k <= cols; k++) {
          const u = (k / cols) * 2 - 1;
          const y = climb * v - 0.75 * v * v;
          const quilt = 0.022 * size * Math.abs(Math.sin(u * 6.5)) * (1 - v * 0.6) * (1 - Math.abs(u) ** 4);
          const lift = Math.abs(u) ** 1.6 * w * 0.42 + quilt + 0.03 * size * Math.sin(v * 8 + i) * Math.abs(u) ** 3;
          const reach = v * (1 - 0.18 * v);
          leaves.position.push(neck[0] + out[0] * size * reach + side[0] * w * u, neck[1] + size * y + lift, neck[2] + out[2] * size * reach + side[2] * w * u);
          leaves.normal.push(0, 1, 0);
          leaves.uv.push(LEAF_SHAPE.broad * 4 + u + 1, v);
          leaves.color.push(hue[0] * fresh * 0.55, hue[1] * fresh * 0.66, hue[2] * fresh * 0.85, 0.55 + 0.4 * ring);
          if (j < rows && k < cols) {
            const q = base + j * (cols + 1) + k;
            leaves.index.push(q, q + 1, q + cols + 2, q, q + cols + 2, q + cols + 1);
          }
        }
      }
      leaves.smooth(base, first);
      spots.push({ at: add(neck, out, size * 0.5), area: size * wide * 1.3, base, count: leaves.count - base });
      cards++;
    }
  };

  /** 화단의 관목과 풀 한 무더기 */
  const clump = (x: number, z: number, r: number, floor: number) => {
    const hue = hues[Math.floor(random() * hues.length)];
    const sort = random();
    if (sort < 0.28) {
      hosta(x, z, r, floor, hue);
      return;
    }
    if (sort < 0.72) {
      puff([x, floor + r * 0.5, z], r, Math.floor(110 * r + 40), 0.27, hue, undefined, floor, 1);
      return;
    }
    for (let i = 0; i < 46; i++) {
      const a = random() * Math.PI * 2;
      const lean = 0.25 + random() * 0.75;
      const along = unit([Math.cos(a) * lean, 1, Math.sin(a) * lean]);
      const fresh = 0.9 + random() * 0.5;
      card([x + Math.cos(a) * 0.08, floor - 0.02, z + Math.sin(a) * 0.08], along, unit([along[0], 1, along[2]]), r * (0.9 + random() * 0.7), 0.1, LEAF_SHAPE.blade, 0.75, [hue[0] * fresh * 1.2, hue[1] * fresh, hue[2] * fresh], 1);
    }
  };
  for (const { minX, maxX, minZ, maxZ } of BEDS) {
    const area = (maxX - minX) * (maxZ - minZ);
    const spot = (edge: number): [number, number] => [minX + edge + random() * (maxX - minX - edge * 2), minZ + edge + random() * (maxZ - minZ - edge * 2)];
    for (let i = 0; i < Math.round(area * 2.3); i++) {
      const [x, z] = spot(0.2);
      clump(x, z, 0.26 + random() * 0.3, soilHeight(x, z));
    }
    // 흙을 덮는 것: 떨어져 누운 마른 잎과 짧은 풀
    for (let i = 0; i < area * 13; i++) fallen(...spot(0.04), soilHeight);
    for (let i = 0; i < area * 5; i++) {
      const [x, z] = spot(0.06);
      const hue = hues[Math.floor(random() * hues.length)];
      for (let j = 0; j < 7; j++) {
        const a = random() * Math.PI * 2;
        const lean = 0.3 + random() * 0.9;
        const along = unit([Math.cos(a) * lean, 1, Math.sin(a) * lean]);
        const fresh = 0.7 + random() * 0.5;
        const at: V3 = [x + spread(0.05), 0, z + spread(0.05)];
        at[1] = soilHeight(at[0], at[2]) - 0.01;
        card(at, along, unit([along[0], 1, along[2]]), 0.07 + random() * 0.1, 0.025, LEAF_SHAPE.blade, 0.7, [hue[0] * fresh, hue[1] * fresh, hue[2] * fresh]);
      }
    }
  }
  // 바닥에도 몇 잎 떨어져, 솟은 돌에는 붙어 있고 웅덩이에는 떠 있다
  for (let i = 0; i < 46; i++) fallen(random() < 0.5 ? -5.9 + spread(0.35) : spread(5), i % 3 ? 4.6 + random() * 2.2 : 4.6 + random(), (x, z) => Math.max(0.002, floorRise(x, z) + 0.01));
  for (const s of [-1, 1]) puff([s * 1.75, 0.82, 6.45], 0.42, 130, 0.24, hues[2], undefined, 0.5, 1);
  puff([LAMP[0] - 0.75, 0.3, LAMP[2] + 0.5], 0.36, 70, 0.24, hues[1], undefined, 0.08, 1);

  // 담쟁이: 갓돌에서 늘어지는 줄기마다 잎을 단다
  const ivy = (at: (s: number) => V3, inward: V3, length: number, strands: number) => {
    for (let i = 0; i < strands; i++) {
      const s0 = (random() + random()) / 2;
      const drop = (0.5 + random() * 1.9) * (1 - Math.abs(s0 * 2 - 1) * 0.6);
      let s = s0;
      for (let y = 0; y < drop; y += 0.075) {
        s += spread(0.05) / length;
        const p = add(at(s), inward, 0.03 + random() * 0.09);
        p[1] = WALL.height + 0.12 - y;
        const fresh = 0.75 + random() * 0.5;
        const size = 0.17 + random() * 0.08;
        card(p, unit([spread(0.5) + inward[0] * 0.5, -1, spread(0.5) + inward[2] * 0.5]), unit([inward[0], 0.5, inward[2]]), size, size, LEAF_SHAPE.ivy, 0.55 + random() * 0.35, [0.85 * fresh, 0.95 * fresh, 0.8 * fresh]);
      }
    }
  };
  ivy((s) => [-3 + s * 3.4, 0, WALL.minZ], [0, 0, 1], 3.4, 46);
  ivy((s) => [3.6 + s * 4.2, 0, WALL.minZ], [0, 0, 1], 4.2, 50);
  ivy((s) => [WALL.minX, 0, -10 + s * 4], [1, 0, 0], 4, 44);
  ivy((s) => [WALL.maxX, 0, -6.5 + s * 4.6], [-1, 0, 0], 4.6, 54);
  ivy((s) => [-7.8 + s * 4.4, 0, WALL.maxZ], [0, 0, -1], 4.4, 56);

  shadeLeaves(leaves.uv, leaves.color, spots);
  return { leaves: leaves.build('pond leaves'), limbs: limbs.geometry('pond limbs'), cards };
}
