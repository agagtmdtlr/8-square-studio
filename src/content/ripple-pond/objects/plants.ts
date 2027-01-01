import { Geometry } from '../../../lib/geometry';
import { createRandom } from '../../../lib/math/random';
import { KIND } from './courtyard';
import { BEDS, KEY, LAMP, TREES, WALL } from './layout';
import { soilHeight } from './soil';

type V3 = [number, number, number];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 꼭짓점을 쌓는 곳 */
class Pile {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly color: number[] = [];
  readonly index: number[] = [];

  get count(): number {
    return this.position.length / 3;
  }

  geometry(label: string, uv: boolean): Geometry {
    const g = new Geometry(label)
      .setAttribute('position', new Float32Array(this.position), 3)
      .setAttribute('normal', new Float32Array(this.normal), 3)
      .setAttribute('color', new Float32Array(this.color), 4)
      .setIndex(this.index);
    return uv ? g.setAttribute('uv', new Float32Array(this.uv), 2) : g;
  }
}

/** 식물 둘: 잎 카드(`pond.leaf`)와 줄기·가지(`pond.solid`의 껍질) */
export interface Plants {
  readonly leaves: Geometry;
  readonly limbs: Geometry;
  readonly cards: number;
}

/** 잎 모양 (셰이더 `uv.x`의 정수 몫): 갸름한 잎이 어긋난 가지, 좁고 긴 풀잎, 둥근 담쟁이 */
export const LEAF_SHAPE = { sprig: 0, blade: 1, ivy: 2 } as const;

/** 모양마다 [길이로 나눈 칸, 양옆을 드는 몫, 끝이 휘는 몫]. 평평한 네모로는 옆에서 종잇장으로 보인다 */
const BEND: Readonly<Record<number, readonly [number, number, number]>> = { [LEAF_SHAPE.sprig]: [2, 0.16, 0.2], [LEAF_SHAPE.blade]: [4, 0.2, 0.34], [LEAF_SHAPE.ivy]: [1, 0.1, 0.12] };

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
  const leaves = new Pile();
  const limbs = new Pile();
  let cards = 0;
  const spots: LeafSpot[] = [];

  /** 밑동 `at`에서 `along`으로 자라는 카드. `facing`은 명암을 정하는 부드러운 법선, `open`은 하늘이 보이는 몫 */
  const card = (at: V3, along: V3, facing: V3, size: number, width: number, shape: number, open: number, tint: V3) => {
    const side = unit(cross(along, add(ball(), facing, 0.6)));
    // 잎이 눕는 쪽이 겉이 되게 카드의 앞면을 고른다
    let out = unit(cross(side, along));
    if (out[0] * facing[0] + out[1] * facing[1] + out[2] * facing[2] < 0) out = [-out[0], -out[1], -out[2]];
    const base = leaves.count;
    const [rows, cup, droop] = BEND[shape];
    // 잎 하나에 꼭짓점이 여럿이라 여기서는 배열을 새로 만들지 않고 바로 쌓는다
    const { position, normal, uv, color } = leaves;
    for (let i = 0; i <= rows; i++) {
      const v = i / rows;
      for (let u = -1; u <= 1; u++) {
        // 가운데가 골이 되게 양옆을 들고, 끝으로 갈수록 뒤로 휜다
        const lift = Math.abs(u) * cup * width - droop * size * v * v;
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
      for (const j of [0, 1]) {
        const a = base + i * 3 + j;
        leaves.index.push(a, a + 1, a + 4, a, a + 4, a + 3);
      }
    }
    spots.push({ at: add(at, along, size * 0.5), area: size * width, base, count: leaves.count - base });
    cards++;
  };

  /** 굵기가 줄어드는 휜 가지 */
  const limb = (from: V3, bend: V3, to: V3, r0: number, r1: number, sides: number, rings: number) => {
    const base = limbs.count;
    for (let i = 0; i <= rings; i++) {
      const t = i / rings;
      const s = 1 - t;
      const p = add(add([from[0] * s * s, from[1] * s * s, from[2] * s * s], bend, 2 * s * t), to, t * t);
      const dir = unit(add(add([0, 0, 0], add(bend, from, -1), s), add(to, bend, -1), t));
      const x = unit(cross(dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      const z = cross(x, dir);
      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * Math.PI * 2;
        const n = add(add([0, 0, 0], x, Math.cos(a)), z, Math.sin(a));
        // 굵은 줄기는 세로로 골이 지고 밑동이 벌어진다
        const ridge = r0 > 0.08 ? 1 + 0.09 * Math.sin(3 * a + t * 4) + 0.05 * Math.sin(5 * a - t * 7) + (r0 > r1 * 1.3 ? 0.55 * Math.exp(-t * 9) : 0) : 1;
        limbs.position.push(...add(p, n, (r0 + (r1 - r0) * t) * ridge));
        limbs.normal.push(...n);
        limbs.color.push(0.17, 0.14, 0.1, KIND.bark);
      }
      if (i === rings) break;
      for (let j = 0; j < sides; j++) {
        const a = base + i * sides + j;
        const b = base + i * sides + ((j + 1) % sides);
        limbs.index.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
  };

  /** 잎 뭉치: 공 모양 속까지 채운다. `heart`는 큰 덩이(머리)의 가운데와 반지름으로, 덩이 안쪽일수록 어둡다 */
  const puff = (at: V3, r: number, count: number, size: number, hue: V3, heart?: { at: V3; r: V3 }, floor = -Infinity) => {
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
      card(p, along, facing, size * (0.75 + random() * 0.5), size * 0.8, LEAF_SHAPE.sprig, Math.max(0.24, open), [hue[0] * fresh, hue[1] * fresh, hue[2] * fresh]);
    }
  };

  const hues: V3[] = [[1, 1, 1], [1.5, 1.15, 0.8], [0.8, 0.95, 1.1], [1.25, 1.2, 0.7]];
  TREES.forEach((tree, n) => {
    const foot: V3 = [tree.x, soilHeight(tree.x, tree.z) - 0.06, tree.z];
    const fork: V3 = [tree.x + spread(0.25), tree.crown - tree.tall * 0.75, tree.z + spread(0.2)];
    const top: V3 = [tree.x + spread(0.3), tree.crown + tree.tall * 0.45, tree.z + spread(0.2)];
    const girth = 0.075 * tree.radius;
    limb(foot, add([(foot[0] + fork[0]) / 2, (foot[1] + fork[1]) / 2, (foot[2] + fork[2]) / 2], [spread(0.3), 0, spread(0.2)]), fork, girth * 1.5, girth, 10, 10);
    limb(fork, add(fork, [spread(0.2), 0.8, spread(0.2)]), top, girth, 0.03, 8, 8);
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
      limb(root, elbow, middle, girth * 0.5, girth * 0.16, 6, 6);
      const big = tree.radius * (0.4 + random() * 0.16);
      const around = 6;
      for (let j = 0; j < around; j++) {
        const out = ball();
        const tip = add(middle, [out[0], out[1] * 0.55 + 0.1, out[2]], big * (j === 0 ? 0.1 : 0.8));
        limb(middle, add(add([0, 0, 0], middle, 0.5), tip, 0.5), tip, girth * 0.15, 0.008, 4, 3);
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

  /** 화단의 관목과 풀 한 무더기 */
  const clump = (x: number, z: number, r: number, floor: number) => {
    const hue = hues[Math.floor(random() * hues.length)];
    if (random() < 0.62) {
      puff([x, floor + r * 0.5, z], r, Math.floor(110 * r + 40), 0.27, hue, undefined, floor);
      return;
    }
    for (let i = 0; i < 46; i++) {
      const a = random() * Math.PI * 2;
      const lean = 0.25 + random() * 0.75;
      const along = unit([Math.cos(a) * lean, 1, Math.sin(a) * lean]);
      const fresh = 0.9 + random() * 0.5;
      card([x + Math.cos(a) * 0.08, floor - 0.02, z + Math.sin(a) * 0.08], along, unit([along[0], 1, along[2]]), r * (0.9 + random() * 0.7), 0.1, LEAF_SHAPE.blade, 0.75, [hue[0] * fresh * 1.2, hue[1] * fresh, hue[2] * fresh]);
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
  // 바닥돌에도 몇 잎 떨어져 젖어 붙어 있다
  for (let i = 0; i < 46; i++) fallen(random() < 0.5 ? -5.9 + spread(0.35) : spread(5), i % 3 ? 4.6 + random() * 2.2 : 4.6 + random(), () => 0.004);
  for (const s of [-1, 1]) puff([s * 1.75, 0.82, 6.45], 0.42, 130, 0.24, hues[2], undefined, 0.5);
  puff([LAMP[0] - 0.75, 0.3, LAMP[2] + 0.5], 0.36, 70, 0.24, hues[1], undefined, 0.08);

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
  return { leaves: leaves.geometry('pond leaves', true), limbs: limbs.geometry('pond limbs', false), cards };
}
