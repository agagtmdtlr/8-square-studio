import { Geometry } from '../../../lib/geometry';
import { noise, pick, ramp, type V3 } from './heap';
import { POOL } from './layout';
import { BED_DEPTH, bedRise, toSide } from './pondBed';

/**
 * 물속에서 자라는 것들 (docs/content/ripplePond.md "수초"): 이끼 앉은 돌, 긴 잎(나사말), 넓은 잎(크립토코리네), 깃잎(붕어마름), 바닥의 이끼 다발.
 * 모두 물 밑의 제자리에 선 모형이고 높이는 물 깊이 `BED_DEPTH`를 기준으로 한다. GPU와 DOM에 의존하지 않는다.
 * 꼭짓점 색의 A는 흔들리는 몫(뿌리 0, 끝 1), `uv`는 (잎을 가로지른 -1~1, 갈래 × 2 + 잎을 따라간 0~1).
 */
export const PLANT_KIND = { leaf: 0, rock: 1, tuft: 2 } as const;

export interface Clump {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}
export interface WaterPlants {
  readonly geometry: Geometry;
  readonly clumps: readonly Clump[];
  /** 앞쪽의 돌을 그리는 인덱스 수. 그 뒤는 포기들이 뒤섞인 차례라 앞에서부터 그리는 만큼 고르게 성겨진다 */
  readonly rocks: number;
}

/** 못 가운데의 무리: 시작하는 자리에서 내려다보이는 곳에도 수초가 선다 */
const GROVES = [[-1.7, -0.9], [1.9, -1.9], [-0.5, -4.3], [0.9, 0.3], [3.0, 1.0], [-3.1, -3.2]] as const;

/** 물 밑 이만큼까지만 자란다 (m) */
const SKIN = 0.025;
const unit = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

class Bed {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly uv: number[] = [];
  /** 포기마다의 인덱스 */
  readonly parts: number[][] = [];
  private part: number[] = [];

  next(): void {
    this.part = [];
    this.parts.push(this.part);
  }
  vertex(p: V3, n: V3, tint: V3, sway: number, across: number, kind: number, along: number): number {
    this.position.push(Math.min(POOL.maxX, Math.max(POOL.minX, p[0])), Math.min(p[1], -SKIN), Math.min(POOL.maxZ, Math.max(POOL.minZ, p[2])));
    this.normal.push(...n);
    this.color.push(tint[0], tint[1], tint[2], sway);
    this.uv.push(across, kind * 2 + Math.min(0.999, along));
    return this.position.length / 3 - 1;
  }
  triangle(...i: number[]): void {
    this.part.push(...i);
  }

  /** 길을 따라 폭이 변하는 잎 한 장. `path(t)`는 가운데 줄, `width(t)`는 반폭, `cup`은 가장자리가 들린 몫 */
  leaf(path: (t: number) => V3, width: (t: number) => number, side: V3, rows: number, tint: V3, rootSway: number, cup = 0.25, wave = 0): void {
    let before: number[] = [];
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const at = path(t);
      const e = 0.02;
      const [a, b] = [path(Math.max(0, t - e)), path(Math.min(1, t + e))];
      const along = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const s = side;
      const n = unit([along[1] * s[2] - along[2] * s[1], along[2] * s[0] - along[0] * s[2], along[0] * s[1] - along[1] * s[0]]);
      const w = width(t);
      const row = [-1, 0, 1].map((u) => {
        const lift = w * (cup * Math.abs(u) + wave * u * Math.sin(t * 19 + u));
        const tilt = unit([n[0] - s[0] * u * cup * 1.6, n[1] - s[1] * u * cup * 1.6, n[2] - s[2] * u * cup * 1.6]);
        return this.vertex([at[0] + s[0] * w * u + n[0] * lift, at[1] + s[1] * w * u + n[1] * lift, at[2] + s[2] * w * u + n[2] * lift], tilt, tint, rootSway + (1 - rootSway) * t, u, PLANT_KIND.leaf, t);
      });
      if (before.length) for (const k of [0, 1]) this.triangle(before[k], before[k + 1], row[k], before[k + 1], row[k + 1], row[k]);
      before = row;
    }
  }
}

let built: WaterPlants | null = null;
export function waterPlants(): WaterPlants {
  if (built) return built;
  const bed = new Bed();
  const clumps: Clump[] = [];
  let seed = 0;
  const random = () => pick(++seed * 0.37, 71.3, 5.1);
  const between = (a: number, b: number) => a + (b - a) * random();
  const ground = (x: number, z: number) => bedRise(x, z) - BED_DEPTH;
  /** 그 자리의 물 깊이 */
  const water = (x: number, z: number) => -ground(x, z);
  const inside = (v: number, axis: 'X' | 'Z', gap: number) => Math.min(POOL[`max${axis}`] - gap, Math.max(POOL[`min${axis}`] + gap, v));

  // 돌: 둘레와 몇 군데에 모여 눕는다
  bed.next();
  const stones: { x: number; z: number; r: number }[] = [];
  for (let tries = 0; tries < 900 && stones.length < 84; tries++) {
    const [x, z] = [between(POOL.minX + 0.12, POOL.maxX - 0.12), between(POOL.minZ + 0.12, POOL.maxZ - 0.12)];
    if (0.75 * noise(x * 0.7 + 90, z * 0.7 + 90, 3) + 0.4 * ramp(1.4, 0.1, toSide(x, z)) < 0.52 + 0.2 * random()) continue;
    // 얕은 데의 돌은 물 위로 솟지 않을 만큼 작다
    const r = Math.min(0.045 + 0.12 * random() ** 2.2, water(x, z) * 0.42);
    if (stones.some((s) => Math.hypot(s.x - x, s.z - z) < (s.r + r) * 0.9)) continue;
    stones.push({ x, z, r });
    const [turn, long, high, own] = [random() * 6.28, between(0.75, 1.3), between(0.5, 0.8), random() * 90];
    const tint: V3 = [0.9 + 0.2 * random(), 1, 0.95 + 0.15 * random()].map((v) => v * (0.7 + 0.5 * pick(own, 1, 2))) as V3;
    const [nu, nv] = [26, 15];
    const at = (u: number, v: number): V3 => {
      const a = u * Math.PI * 2;
      const b = (v - 0.5) * Math.PI;
      const d: V3 = [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)];
      // 물에 닳아 모서리가 무딘 돌
      const k = r * (0.72 + 0.5 * noise(d[0] * 1.3 + own, d[1] * 1.3 + 9, d[2] * 1.3 + 9) + 0.14 * noise(d[0] * 4 + own, d[1] * 4 + 9, d[2] * 4 + 9));
      const [px, pz] = [d[0] * k * long, (d[2] * k) / long];
      return [x + px * Math.cos(turn) - pz * Math.sin(turn), ground(x, z) + r * high * 0.55 + d[1] * k * high, z + px * Math.sin(turn) + pz * Math.cos(turn)];
    };
    const first = bed.position.length / 3;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const [u, v] = [i / nu, j / nv];
        const [p, px, pz] = [at(u, v), at(u + 0.01, v), at(u, Math.min(1, v + 0.01))];
        const [q, e] = [at(u - 0.01, v), at(u, Math.max(0, v - 0.01))];
        const s: V3 = [px[0] - q[0], px[1] - q[1], px[2] - q[2]];
        const t: V3 = [pz[0] - e[0], pz[1] - e[1], pz[2] - e[2]];
        const pole = j === 0 || j === nv;
        const n: V3 = pole ? [0, j === 0 ? -1 : 1, 0] : unit([t[1] * s[2] - t[2] * s[1], t[2] * s[0] - t[0] * s[2], t[0] * s[1] - t[1] * s[0]]);
        bed.vertex(p, n, tint, 0, 0, PLANT_KIND.rock, 0.5);
        if (i === nu || j === nv) continue;
        const a = first + j * (nu + 1) + i;
        bed.triangle(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
      }
    }
  }
  const rocks = bed.parts[0].length;

  /** 포기 자리: 벽 곁과 몇 군데의 무리에 모이고 가운데는 트인다 */
  const settle = (want: number, radius: readonly [number, number], grove: number, grow: (x: number, z: number, r: number) => void) => {
    for (let tries = 0, done = 0; tries < want * 60 && done < want; tries++) {
      const r = between(...radius);
      const [x, z] = [between(POOL.minX + 0.1, POOL.maxX - 0.1), between(POOL.minZ + 0.1, POOL.maxZ - 0.1)];
      if (0.85 * noise(x * 0.55 + grove, z * 0.55 + grove, 4) + 0.42 * Math.max(ramp(1.6, 0.2, toSide(x, z)), ramp(0.75, 0.35, Math.min(...GROVES.map(([gx, gz]) => Math.hypot(x - gx, z - gz))))) < 0.56 + 0.16 * random() + 0.2 * ramp(0.6, 0.85, water(x, z))) continue;
      if (clumps.some((c) => Math.hypot(c.x - x, c.z - z) < (c.radius + r) * 0.75)) continue;
      clumps.push({ x, z, radius: r });
      grow(x, z, r);
      done++;
    }
  };

  // 긴 잎: 물낯 바로 밑까지 자라 물이 흐르는 쪽으로 눕는다
  settle(74, [0.09, 0.19], 15, (x, z, r) => {
    const flow = noise(x * 0.3 + 5, z * 0.3 + 5, 2) * 9;
    const count = Math.round(between(14, 30));
    for (let k = 0; k < count; k++) {
      if (k % 10 === 0) bed.next();
      const a = random() * 6.28;
      const d = Math.sqrt(random()) * r * 0.55;
      const root: V3 = [inside(x + Math.cos(a) * d, 'X', 0.03), 0, inside(z + Math.sin(a) * d, 'Z', 0.03)];
      root[1] = ground(root[0], root[2]) - 0.01;
      // 깊은 데의 잎일수록 빛을 찾아 길게 자란다
      const length = between(0.2, 0.52) + Math.max(0, -root[1] - 0.35) * between(0.5, 1.15);
      const lean = flow + between(-0.9, 0.9);
      const way: V3 = [Math.cos(lean), 0, Math.sin(lean)];
      const top = Math.min(-SKIN - 0.01 - 0.05 * random() - root[1], length * between(0.62, 0.9));
      const reach = Math.sqrt(Math.max(0.0004, length * length - top * top));
      const fresh = between(0.65, 1.2);
      const old = random() < 0.16 ? 1 : 0;
      const tint: V3 = [(0.095 + 0.1 * old) * fresh, (0.18 - 0.04 * old) * fresh, 0.025 * fresh];
      const w = between(0.0035, 0.0062);
      const turn = lean + 1.57 + between(-0.7, 0.7);
      bed.leaf(
        (t) => [inside(root[0] + way[0] * reach * t ** 2.1, 'X', 0.01), root[1] + top * (1 - (1 - t) ** 1.9), inside(root[2] + way[2] * reach * t ** 2.1, 'Z', 0.01)],
        (t) => w * Math.min(1, 0.55 + 3 * t) * (1 - ramp(0.82, 1, t) * 0.95),
        [Math.cos(turn), 0, Math.sin(turn)], 11, tint, 0, 0.18,
      );
    }
  });
  // 넓은 잎: 밑동에서 사방으로 벌어진다
  settle(84, [0.09, 0.17], 44, (x, z, r) => {
    const red = random() < 0.4 ? 1 : 0;
    const count = Math.round(between(8, 16));
    bed.next();
    for (let k = 0; k < count; k++) {
      const a = k * 2.4 + random();
      const out: V3 = [Math.cos(a), 0, Math.sin(a)];
      const size = r * between(0.75, 1.35);
      const rise = Math.min(Math.max(0.03, water(x, z) - 0.07), size * between(0.7, 1.5));
      const base = ground(x, z);
      const fresh = between(0.7, 1.25);
      const tint: V3 = red ? [0.19 * fresh, 0.095 * fresh, 0.035 * fresh] : [0.095 * fresh, 0.15 * fresh, 0.03 * fresh];
      bed.leaf(
        (t) => [inside(x + out[0] * size * (0.1 + 1.05 * t ** 1.3), 'X', 0.01), base + rise * (Math.sin(Math.min(1, t * 1.25) * 1.57) - 0.45 * Math.max(0, t - 0.6)), inside(z + out[2] * size * (0.1 + 1.05 * t ** 1.3), 'Z', 0.01)],
        (t) => (t < 0.3 ? 0.0022 : 0.0022 + size * 0.17 * Math.sin(((t - 0.3) / 0.7) ** 0.75 * Math.PI) ** 0.8),
        [-out[2], 0, out[0]], 13, tint, 0, 0.3, 0.16,
      );
    }
  });
  // 깃잎: 줄기 마디마다 바늘잎이 돌려난다
  settle(52, [0.08, 0.15], 77, (x, z, r) => {
    const count = Math.round(between(6, 12));
    for (let k = 0; k < count; k++) {
      bed.next();
      const a = random() * 6.28;
      const d = Math.sqrt(random()) * r * 0.8;
      const [rx, rz] = [inside(x + Math.cos(a) * d, 'X', 0.04), inside(z + Math.sin(a) * d, 'Z', 0.04)];
      const base = ground(rx, rz);
      const tall = Math.min(-SKIN - 0.015 - base, between(0.12, 0.32) * (1 + Math.max(0, -base - 0.35)));
      const lean: V3 = [between(-0.3, 0.3), 1, between(-0.3, 0.3)];
      const fresh = between(0.75, 1.25);
      const stem = (t: number): V3 => [inside(rx + lean[0] * tall * t * t, 'X', 0.02), base + tall * t, inside(rz + lean[2] * tall * t * t, 'Z', 0.02)];
      bed.leaf(stem, () => 0.0014, [1, 0, 0], 6, [0.11 * fresh, 0.12 * fresh, 0.035 * fresh], 0);
      const whorls = Math.round(tall / 0.0135);
      for (let j = 2; j <= whorls; j++) {
        const t = j / whorls;
        const c = stem(t);
        const long = between(0.016, 0.026) * (1 - 0.55 * ramp(0.75, 1, t));
        // 끝의 어린 잎일수록 밝다
        const tint: V3 = [(0.07 + 0.07 * t) * fresh, (0.13 + 0.11 * t) * fresh, 0.028 * fresh];
        for (let i = 0; i < 9; i++) {
          const b = i * 0.698 + j * 0.35;
          const o: V3 = [Math.cos(b), 0, Math.sin(b)];
          const n = unit([o[0] * 0.5, 1, o[2] * 0.5]);
          const w = 0.0013;
          const e = bed.vertex([c[0] - o[2] * w, c[1], c[2] + o[0] * w], n, [tint[0] * 0.6, tint[1] * 0.6, tint[2] * 0.6], t, -1, PLANT_KIND.tuft, 0);
          bed.vertex([c[0] + o[2] * w, c[1], c[2] - o[0] * w], n, [tint[0] * 0.6, tint[1] * 0.6, tint[2] * 0.6], t, 1, PLANT_KIND.tuft, 0);
          bed.vertex([c[0] + o[0] * long, c[1] + long * 0.55, c[2] + o[2] * long], n, tint, t, 0, PLANT_KIND.tuft, 1);
          bed.triangle(e, e + 1, e + 2);
        }
      }
    }
  });
  // 이끼 다발: 바닥과 돌 곁에 깔린다
  for (let k = 0; k < 5200; k++) {
    if (k % 40 === 0) bed.next();
    const [x, z] = [between(POOL.minX + 0.03, POOL.maxX - 0.03), between(POOL.minZ + 0.03, POOL.maxZ - 0.03)];
    const thick = 0.6 * noise(x * 0.8 + 70, z * 0.8 + 70, 6) + 0.3 * noise(x * 2.6 + 9, z * 2.6 + 9, 8) + 0.3 * ramp(0.6, 0, toSide(x, z));
    if (thick < 0.5 + 0.14 * random()) continue;
    const base = ground(x, z) + 0.012;
    const fresh = between(0.6, 1.2);
    for (let i = 0; i < 11; i++) {
      const a = random() * 6.28;
      const d = random() * 0.022;
      const long = between(0.012, 0.034);
      const o: V3 = [Math.cos(a), 0, Math.sin(a)];
      const c: V3 = [x + o[0] * d, base, z + o[2] * d];
      const w = between(0.0012, 0.0022);
      const tint: V3 = [0.07 * fresh, 0.17 * fresh, 0.03 * fresh];
      const n = unit([o[0] * 0.6, 1, o[2] * 0.6]);
      const e = bed.vertex([c[0] - o[2] * w, c[1], c[2] + o[0] * w], n, [tint[0] * 0.35, tint[1] * 0.35, tint[2] * 0.35], 0, -1, PLANT_KIND.tuft, 0);
      bed.vertex([c[0] + o[2] * w, c[1], c[2] - o[0] * w], n, [tint[0] * 0.35, tint[1] * 0.35, tint[2] * 0.35], 0, 1, PLANT_KIND.tuft, 0);
      bed.vertex([c[0] + o[0] * long * 0.7, c[1] + long, c[2] + o[2] * long * 0.7], n, tint, 0.15, 0, PLANT_KIND.tuft, 1);
      bed.triangle(e, e + 1, e + 2);
    }
  }

  const rest = bed.parts.slice(1).map((part, i) => ({ part, at: pick(i, 3.3, 8.8) }));
  rest.sort((a, b) => a.at - b.at);
  const geometry = new Geometry('water plants')
    .setAttribute('position', new Float32Array(bed.position), 3)
    .setAttribute('normal', new Float32Array(bed.normal), 3)
    .setAttribute('color', new Float32Array(bed.color), 4)
    .setAttribute('uv', new Float32Array(bed.uv), 2);
  const index = new Uint32Array(bed.parts.reduce((n, p) => n + p.length, 0));
  index.set(bed.parts[0]);
  let n = rocks;
  for (const { part } of rest) {
    index.set(part, n);
    n += part.length;
  }
  geometry.index = index;
  return (built = { geometry, clumps, rocks });
}
