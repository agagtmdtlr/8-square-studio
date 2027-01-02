import { Geometry } from '../../../lib/geometry';
import { noise, pick, ramp, type V3 } from './heap';
import { POOL } from './layout';
import { BED_DEPTH, bedRise, toSide } from './pondBed';
import { PLANT_KIND, PlantHeap } from './plantHeap';

/**
 * 물 위로 자란 것들 (docs/content/ripplePond.md "물 위로 자란 풀과 연잎"): 창포, 골풀, 보풀, 연잎. 바닥에서 물 위까지 한 모형이고,
 * 물속 그림(`underwater.ts`)이 물 밑의 몫을, 재질 `pond.marsh`가 물 위의 몫을 그린다. GPU와 DOM에 의존하지 않는다.
 */
interface Spot {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}
export interface Marsh {
  readonly above: Geometry;
  readonly index: readonly number[];
  /** 밑동이 차지한 자리 */
  readonly clumps: readonly Spot[];
  /** 연잎이 바닥에 그늘을 드리우는 자리 */
  readonly pads: readonly Spot[];
}

/** 연잎이 모인 자리 (x, z, 퍼진 반지름, 잎의 수). 가운데의 깊은 골은 비워 물이 보인다 */
export const LOTUS = [[-3.5, -0.9, 1.1, 15], [3.2, -2.5, 1.3, 19], [0.7, -5.1, 1.2, 15], [-3.3, -6.3, 1.2, 15], [3.7, 1.9, 1.0, 12], [-3.9, 2.9, 0.8, 8], [1.6, -0.6, 0.5, 5]] as const;

let built: Marsh | null = null;
export function marsh(): Marsh {
  if (built) return built;
  const heap = new PlantHeap(true);
  const clumps: Spot[] = [];
  const pads: Spot[] = [];
  let seed = 0;
  const random = () => pick(++seed * 0.53, 19.1, 44.7);
  const between = (a: number, b: number) => a + (b - a) * random();
  const ground = (x: number, z: number) => bedRise(x, z) - BED_DEPTH;
  const within = (x: number, z: number, gap: number) => toSide(x, z) > gap;

  /** 둥글게 읽히는 줄기: 엇갈린 띠 둘 */
  const stalk = (from: V3, to: V3, bow: V3, wide: number, tint: V3, rows = 8, tip = 0.8) => {
    const path = (t: number): V3 => [0, 1, 2].map((k) => from[k] + (to[k] - from[k]) * t + bow[k] * Math.sin(t * Math.PI) * 0.5) as V3;
    for (const a of [0.4, 1.97]) heap.leaf(path, (t) => wide * (1 - (1 - tip) * t), [Math.cos(a), 0, Math.sin(a)], rows, tint, 0, 0.5);
  };

  /** 연잎 한 장. 떠 있는 잎은 한쪽이 갈라져 있고, 물 위로 선 잎은 가운데가 꺼진 깔때기다 */
  const pad = (x: number, y: number, z: number, r: number, raised: boolean) => {
    heap.next();
    const [turn, own, notch] = [random() * 6.283, random() * 6.283, raised ? 0 : between(0.05, 0.16)];
    const tilt = raised ? [between(-0.3, 0.3), between(-0.3, 0.3)] : [0, 0];
    const old = random() < 0.2 ? random() : 0;
    const fresh = between(0.75, 1.2);
    const tint: V3 = [(0.085 + 0.1 * old) * fresh, (0.17 - 0.02 * old) * fresh, 0.042 * fresh];
    const deep = between(0.16, 0.42);
    const at = (s: number, a: number): V3 => {
      const rim = 1 + 0.05 * Math.sin(a * 3 + own) + 0.025 * Math.sin(a * 7 + own * 2);
      const d = r * s * rim;
      const [dx, dz] = [Math.cos(a + turn) * d, Math.sin(a + turn) * d];
      const lift = raised
        ? r * (deep * s ** 1.5 - 0.16 * s ** 5 + 0.1 * s * s * Math.sin(a * 2 + own) + 0.05 * s ** 3 * Math.sin(a * 7 + own))
        : r * (0.07 * s ** 9 + 0.018 * s * s * (1 + Math.sin(a * 5 + own)));
      return [x + dx, y + lift + dx * tilt[0] + dz * tilt[1], z + dz];
    };
    const [rings, parts] = [8, 44];
    const first = heap.position.length / 3;
    for (let j = 0; j <= rings; j++) {
      const s = 0.02 + 0.98 * (j / rings) ** 0.85;
      for (let i = 0; i <= parts; i++) {
        const a = notch + ((6.283 - notch * 2) * i) / parts;
        const [p, q0, q1, r0, r1] = [at(s, a), at(s, a - 0.04), at(s, a + 0.04), at(Math.max(0, s - 0.03), a), at(s + 0.03, a)];
        const [u, v] = [[q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]], [r1[0] - r0[0], r1[1] - r0[1], r1[2] - r0[2]]];
        let n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = (Math.hypot(...n) || 1) * (n[1] < 0 ? -1 : 1);
        n = [n[0] / l, n[1] / l, n[2] / l];
        // 잎맥은 잎 안의 자리로 그린다
        heap.vertex(p, n, tint, raised ? 1 : 0, Math.cos(a) * s, PLANT_KIND.pad, (Math.sin(a) * s + 1) * 0.499);
        if (!i || !j) continue;
        const k = first + j * (parts + 1) + i;
        heap.triangle(k, k - 1, k - parts - 1, k - 1, k - parts - 2, k - parts - 1);
      }
    }
  };

  const floating: { x: number; z: number; r: number }[] = [];
  for (const [cx, cz, spread, want] of LOTUS) {
    for (let tries = 0, done = 0; tries < want * 30 && done < want; tries++) {
      const a = random() * 6.283;
      const d = Math.sqrt(random()) * spread;
      const [x, z] = [cx + Math.cos(a) * d, cz + Math.sin(a) * d];
      const raised = random() < 0.36;
      const r = raised ? between(0.1, 0.25) : 0.06 + 0.19 * random() ** 1.3;
      if (!within(x, z, r + 0.04)) continue;
      // 뜬 잎끼리는 겹치지 않고, 선 잎은 그 위로 포개진다
      if (floating.some((o) => Math.hypot(o.x - x, o.z - z) < (raised ? 0.4 : 1.03) * (o.r + r))) continue;
      const y = raised ? between(0.07, 0.34) : 0.013;
      floating.push({ x, z, r });
      pads.push({ x, z, radius: r * 0.85 });
      pad(x, y, z, r, raised);
      const [rx, rz] = [x + between(-0.12, 0.12), z + between(-0.12, 0.12)];
      if (within(rx, rz, 0.03)) stalk([rx, ground(rx, rz) - 0.01, rz], [x, y - (raised ? 0 : 0.006), z], [between(-0.08, 0.08), 0, between(-0.08, 0.08)], raised ? 0.0042 : 0.0026, [0.075, 0.12, 0.035], 10, 0.9);
      done++;
    }
  }

  const settle = (want: number, grove: number, edge: number, deepest: number, radius: readonly [number, number], grow: (x: number, z: number, r: number) => void) => {
    for (let tries = 0, done = 0; tries < want * 80 && done < want; tries++) {
      const r = between(...radius);
      const [x, z] = [between(POOL.minX + 0.08, POOL.maxX - 0.08), between(POOL.minZ + 0.08, POOL.maxZ - 0.08)];
      if (toSide(x, z) > edge || -ground(x, z) > deepest) continue;
      if (noise(x * 0.7 + grove, z * 0.7 + grove, 2) < 0.32 + 0.24 * random()) continue;
      if (clumps.some((c) => Math.hypot(c.x - x, c.z - z) < (c.radius + r) * 0.9)) continue;
      clumps.push({ x, z, radius: r });
      grow(x, z, r);
      done++;
    }
  };
  const root = (x: number, z: number, r: number): V3 => {
    const [a, d] = [random() * 6.283, Math.sqrt(random()) * r];
    const px = Math.min(POOL.maxX - 0.02, Math.max(POOL.minX + 0.02, x + Math.cos(a) * d));
    const pz = Math.min(POOL.maxZ - 0.02, Math.max(POOL.minZ + 0.02, z + Math.sin(a) * d));
    return [px, ground(px, pz) - 0.01, pz];
  };

  // 창포: 못가에 선 칼 같은 잎. 큰 잎은 끝이 휘어 처진다
  settle(74, 21, 0.7, 0.6, [0.05, 0.15], (x, z, r) => {
    const grown = between(0.16, 0.52) + r * 3.0;
    const count = Math.round(between(7, 13) * (0.5 + r * 6));
    for (let k = 0; k < count; k++) {
      if (k % 4 === 0) heap.next();
      const at = root(x, z, r * 0.6);
      const a = random() * 6.283;
      const tall = -at[1] + grown * between(0.45, 1);
      const reach = tall * between(0.05, 0.34);
      const droop = between(0, 0.3) * ramp(0.5, 0.95, grown);
      const fresh = between(0.7, 1.25);
      const old = random() < 0.12 ? 1 : 0;
      const wide = between(0.0045, 0.0085);
      const face = a + 1.57 + between(-0.6, 0.6);
      heap.leaf(
        (t) => [at[0] + Math.cos(a) * reach * t ** 2, at[1] + tall * (t - droop * t ** 4), at[2] + Math.sin(a) * reach * t ** 2],
        (t) => wide * Math.min(1, 0.7 + t) * (1 - ramp(0.55, 1, t) * 0.96),
        [Math.cos(face), 0, Math.sin(face)], 14, [(0.085 + 0.13 * old) * fresh, (0.21 - 0.03 * old) * fresh, 0.04 * fresh], 0, 0.35,
      );
    }
  });
  // 골풀: 가는 줄기가 다발로 곧게 선다
  settle(64, 57, 1.3, 0.5, [0.03, 0.1], (x, z, r) => {
    const grown = between(0.08, 0.3) + r * 2.4;
    const count = Math.round(between(10, 18) * (0.5 + r * 8));
    for (let k = 0; k < count; k++) {
      if (k % 6 === 0) heap.next();
      const at = root(x, z, r);
      const top = grown * between(0.5, 1);
      const lean = [at[0] - x, at[2] - z].map((v) => v * between(0.4, 1.4) + between(-0.04, 0.04));
      const fresh = between(0.7, 1.2);
      stalk(at, [at[0] + lean[0], top, at[2] + lean[1]], [0, 0, 0], between(0.0016, 0.0026), [0.075 * fresh, 0.18 * fresh, 0.045 * fresh], 7, 0.35);
    }
  });
  // 보풀: 잎자루 끝에 넓은 잎이 비스듬히 선다
  settle(76, 83, 9, 0.42, [0.05, 0.13], (x, z, r) => {
    const count = Math.round(between(4, 8));
    for (let k = 0; k < count; k++) {
      heap.next();
      const at = root(x, z, r * 0.4);
      const a = k * 2.4 + random();
      const size = between(0.4, 0.75) * (0.05 + r * 0.9);
      const top = between(0.02, 0.06) + r * between(0.3, 1.3);
      const end: V3 = [at[0] + Math.cos(a) * r * 1.1, top, at[2] + Math.sin(a) * r * 1.1];
      if (!within(end[0], end[2], 0.02)) continue;
      const fresh = between(0.75, 1.25);
      const tint: V3 = [0.075 * fresh, 0.175 * fresh, 0.035 * fresh];
      stalk(at, end, [-Math.cos(a) * r * 0.5, 0, -Math.sin(a) * r * 0.5], 0.0022, tint, 7);
      const long = size * 1.5;
      const pitch = between(0.1, 0.7);
      heap.leaf(
        (t) => [end[0] + Math.cos(a) * long * t, Math.max(0.01, end[1] + long * (pitch * t - 0.75 * t * t)), end[2] + Math.sin(a) * long * t],
        (t) => 0.001 + size * 0.42 * Math.sin(t ** 0.62 * Math.PI) ** 0.85,
        [-Math.sin(a), 0, Math.cos(a)], 11, tint, 0.8, 0.28, 0.05,
      );
    }
  });

  const index = heap.parts.flat();
  const above = new Geometry('marsh')
    .setAttribute('position', new Float32Array(heap.position), 3)
    .setAttribute('normal', new Float32Array(heap.normal), 3)
    .setAttribute('color', new Float32Array(heap.color), 4)
    .setAttribute('uv', new Float32Array(heap.uv), 2);
  above.setIndex(index);
  return (built = { above, index, clumps, pads });
}
