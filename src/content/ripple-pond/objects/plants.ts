import { Geometry } from '../../../lib/geometry';
import { createRandom } from '../../../lib/math/random';
import { KIND } from './courtyard';
import { BED, LAMP, TREES, WALL } from './layout';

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

  /** 밑동 `at`에서 `along`으로 자라는 카드. `facing`은 명암을 정하는 부드러운 법선, `open`은 하늘이 보이는 몫 */
  const card = (at: V3, along: V3, facing: V3, size: number, width: number, shape: number, open: number, tint: V3) => {
    const side = unit(cross(along, add(ball(), facing, 0.6)));
    const base = leaves.count;
    for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      leaves.position.push(...add(add(at, side, u * width * 0.5), along, v * size));
      leaves.normal.push(...facing);
      leaves.uv.push(shape * 4 + u + 1, v);
      leaves.color.push(...tint, open);
    }
    leaves.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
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
        limbs.position.push(...add(p, n, r0 + (r1 - r0) * t));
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
    const foot: V3 = [tree.x, BED.soil - 0.05, tree.z];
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
  const row = (x0: number, x1: number, z0: number, z1: number) => {
    const count = Math.round((x1 - x0) * (z1 - z0) * 2.6);
    for (let i = 0; i < count; i++) clump(x0 + 0.2 + random() * (x1 - x0 - 0.4), z0 + 0.2 + random() * (z1 - z0 - 0.4), 0.26 + random() * 0.3, BED.soil);
  };
  const W = WALL;
  const d = BED.depth;
  row(W.minX, W.maxX, W.minZ, W.minZ + d);
  row(W.minX, W.minX + d, W.minZ + d + 0.4, 3.9);
  row(W.maxX - d, W.maxX, W.minZ + d + 0.4, 2.2);
  row(5.4, W.maxX, 4.9, W.maxZ);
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
        p[1] = W.height + 0.12 - y;
        const fresh = 0.75 + random() * 0.5;
        const size = 0.17 + random() * 0.08;
        card(p, unit([spread(0.5) + inward[0] * 0.5, -1, spread(0.5) + inward[2] * 0.5]), unit([inward[0], 0.5, inward[2]]), size, size, LEAF_SHAPE.ivy, 0.55 + random() * 0.35, [0.85 * fresh, 0.95 * fresh, 0.8 * fresh]);
      }
    }
  };
  ivy((s) => [-3 + s * 3.4, 0, W.minZ], [0, 0, 1], 3.4, 46);
  ivy((s) => [3.6 + s * 4.2, 0, W.minZ], [0, 0, 1], 4.2, 50);
  ivy((s) => [W.minX, 0, -10 + s * 4], [1, 0, 0], 4, 44);
  ivy((s) => [W.maxX, 0, -6.5 + s * 4.6], [-1, 0, 0], 4.6, 54);
  ivy((s) => [-7.8 + s * 4.4, 0, W.maxZ], [0, 0, -1], 4.4, 56);

  return { leaves: leaves.geometry('pond leaves', true), limbs: limbs.geometry('pond limbs', false), cards };
}
