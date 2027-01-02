import { type BoughSample, sampleBough, type Bough } from './boughs';
import { type Heap, noise, ramp, type V3 } from './heap';
import { barkTilt, KIND } from './kinds';
import { soilHeight } from './soil';

/** 손으로 잡은 뼈대에서 짓는 나무의 모형 (docs/content/ripplePond.md "나무의 자란 모양"). GPU와 DOM에 의존하지 않는다 */

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 나무를 쌓는 데 쓰는 것. 잎은 `plants.ts`의 카드로 단다 */
export interface TreeTools {
  readonly limbs: Heap;
  readonly random: () => number;
  /** 좁고 긴 잎 한 장 */
  narrow(at: V3, along: V3, facing: V3, size: number, width: number, open: number, tint: V3): void;
  /** 넓은 잎의 뭉치. `flat`이 작을수록 납작하다 */
  cluster(at: V3, r: number, count: number, size: number, flat: number): void;
}

/** 물 위로 늘어진 가지가 멈추는 높이 */
const LOWEST = 0.5;

/** 휘어 누운 굵은 가지. 둘레의 그물을 줄기의 쪽에 맞춰 돌리고, 밑동이면 뿌리가 벌어져 흙에 묻힌다 */
function barkTube({ limbs, random }: TreeTools, bough: Bough, seed: number, rooted: boolean): void {
  const rings = rooted ? 110 : 44;
  const sides = rooted ? 44 : 18;
  const path = sampleBough(bough, rings);
  const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const foot = path[0].at;
  // 고리마다의 두 축: 앞 고리의 축을 새 쪽에 맞춰 눕혀 그물이 비틀리지 않는다
  let side: V3 = [1, 0, 0];
  const frames = path.map(({ at }, i) => {
    const a = path[Math.max(0, i - 1)].at;
    const b = path[Math.min(rings, i + 1)].at;
    let along = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    if (rooted) along = unit(add(along, [0, 1, 0], 4 * Math.exp(-(at[1] - foot[1]) * 5)));
    side = unit(add(side, along, -dot(side, along)));
    return { side, other: cross(along, side), tilt: barkTilt(Math.atan2(along[bough.toward === 'x' ? 0 : 2], along[1])) };
  });
  const roots = Array.from({ length: 7 }, (_, i) => ({ a: (i / 7) * Math.PI * 2 + (random() - 0.5) * 0.6, long: (0.3 + random() * 0.4) * Math.min(1, bough.thick[0] / 0.25) }));
  const knots = Array.from({ length: rooted ? 9 : 3 }, () => ({ a: random() * Math.PI * 2, t: 0.1 + random() * 0.75, r: 0.09 + random() * 0.1 }));
  const length = path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.at[0] - path[i].at[0], p.at[1] - path[i].at[1], p.at[2] - path[i].at[2]), 0);
  limbs.net(sides, rings, true, (u, v) => {
    const i = Math.round(v * rings);
    const { at, radius } = path[i];
    const { side: x, other: z, tilt } = frames[i];
    const a = u * Math.PI * 2;
    const n: V3 = [x[0] * Math.cos(a) + z[0] * Math.sin(a), x[1] * Math.cos(a) + z[1] * Math.sin(a), x[2] * Math.cos(a) + z[2] * Math.sin(a)];
    const s = v * length;
    // 골은 줄기를 따라 길게 이어지며 천천히 감긴다
    const q = a + s * 0.45;
    const groove = noise(Math.cos(q) * 3.6 + seed * 7 + 20, Math.sin(q) * 3.6 + 20, s * 1.1 + 3);
    const fine = noise(Math.cos(q) * 9 + seed + 20, Math.sin(q) * 9 + 20, s * 4 + 9);
    let r = radius * (1 + 0.13 * Math.sin(2 * a + s * 1.3 + seed) + 0.07 * Math.sin(3 * a - s * 0.9) + 0.5 * (groove - 0.5)) + 0.03 * (fine - 0.5) * Math.min(1, radius / 0.1);
    // 굵기가 고르지 않게 군데군데 부푼다
    r *= 1 + 0.35 * (noise(s * 1.4 + seed * 5, 3.5) - 0.5) + 0.4 * (noise(Math.cos(a) * 1.3 + 9, Math.sin(a) * 1.3 + 9, s * 1.9 + seed) - 0.5);
    for (const k of knots) {
      const d = Math.hypot(turn(a - k.a) * radius, (v - k.t) * length);
      const big = Math.min(1, radius / 0.16);
      r += (0.05 * ramp(k.r, k.r * 0.45, d) - 0.06 * ramp(k.r * 0.45, 0, d)) * big;
    }
    let sink = 0;
    const up = at[1] - foot[1];
    if (rooted) {
      let flare = 0.09 * Math.exp(-up * 4);
      for (const root of roots) flare = Math.max(flare, root.long * Math.exp(-((turn(a - root.a) / 0.27) ** 2)) * Math.exp(-up * 7));
      r += flare;
      if (flare > 0.06) sink = (soilHeight(at[0] + n[0] * r, at[2] + n[2] * r) - soilHeight(foot[0], foot[2])) * ramp(0.4, 0, up);
    }
    const shade = 1.05 + 0.9 * groove;
    const kind = (bough.toward === 'x' ? KIND.bark : KIND.barkZ) + tilt;
    const p = add([...at], n, r);
    return { p: [p[0], p[1] + sink, p[2]], n, c: [0.17 * shade, 0.14 * shade, 0.1 * shade, kind] };
  });
}

/** 가는 가지: 자리들을 잇는 관 */
function twig({ limbs }: TreeTools, path: readonly V3[], r0: number, r1: number, sides: number): void {
  const last = path.length - 1;
  limbs.net(sides, last, true, (u, v) => {
    const i = Math.round(v * last);
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(last, i + 1)];
    const along = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const x = unit(cross(along, Math.abs(along[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]));
    const z = cross(x, along);
    const n = add([x[0] * Math.cos(u * Math.PI * 2), x[1] * Math.cos(u * Math.PI * 2), x[2] * Math.cos(u * Math.PI * 2)], z, Math.sin(u * Math.PI * 2));
    return { p: add([...path[i]], n, r0 + (r1 - r0) * v), n, c: [0.15, 0.13, 0.085, KIND.bark] };
  });
}

/** 늘어진 잎가지 하나: 밖으로 조금 나갔다가 제 무게로 처지고, 좁은 잎이 어긋나게 달린다 */
function strand(tools: TreeTools, from: V3, out: V3, length: number, hue: V3): void {
  const { random, narrow } = tools;
  const step = 0.095;
  const path: V3[] = [from];
  const drift: V3 = [(random() - 0.5) * 0.3, 0, (random() - 0.5) * 0.3];
  for (let s = step; s < length; s += step) {
    const at = path[path.length - 1];
    const fall = Math.min(1, s / 0.34);
    const along = unit([out[0] * (1 - fall) + drift[0] * fall + (random() - 0.5) * 0.16, 0.25 - 1.25 * fall, out[2] * (1 - fall) + drift[2] * fall + (random() - 0.5) * 0.16]);
    const next = add(at, along, step);
    if (next[1] < LOWEST) break;
    path.push(next);
  }
  if (path.length < 3) return;
  twig(tools, path.filter((_, i) => i % 2 === 0 || i === path.length - 1), 0.0055, 0.002, 3);
  const fresh = 0.8 + random() * 0.45;
  for (let i = 1; i < path.length; i++) {
    const t = i / path.length;
    for (let m = 0; m < 3; m++) {
      const a = (i * 3 + m) * 2.4 + random();
      const aside: V3 = [Math.cos(a), 0, Math.sin(a)];
      const wide = 0.35 + 0.5 * random();
      const along = unit([aside[0] * wide, -1, aside[2] * wide]);
      const pale = fresh * (0.85 + 0.4 * t) * (0.85 + 0.3 * random());
      const at = add(path[i], [0, 1, 0], -step * (m / 3));
      narrow(at, along, unit(add(add(aside, out, 0.8), [0, 0.45, 0])), 0.1 + 0.07 * random(), 0.024 + 0.01 * random(), 0.62 + 0.3 * random(), [hue[0] * pale, hue[1] * pale, hue[2] * pale]);
    }
  }
}

/** 버드나무의 잎: 사방으로 뻗은 잔가지에서 물 위로 발처럼 늘어진다 */
function weep(tools: TreeTools, boughs: readonly Bough[], hue: V3): void {
  const { random } = tools;
  boughs.forEach((bough, n) => {
    const count = 120;
    const path: BoughSample[] = sampleBough(bough, count);
    // 줄기는 갈라진 뒤부터, 가지는 거의 처음부터 잔가지를 낸다
    const first = n === 0 ? 0.5 : 0.4;
    const long = path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.at[0] - path[i].at[0], p.at[1] - path[i].at[1], p.at[2] - path[i].at[2]), 0);
    const shoots = Math.round(long * (1 - first) * 10.5);
    for (let k = 0; k < shoots; k++) {
      // 끝으로 갈수록 촘촘해, 가지 끝이 잎에 묻힌다
      const t = first + (1 - first) * Math.min(1, (k + random()) / shoots) ** 0.75;
      const i = Math.min(count - 1, Math.floor(t * count));
      const { at, radius } = path[i];
      const ahead = unit([path[i + 1].at[0] - at[0], 0, path[i + 1].at[2] - at[2]]);
      const a = Math.atan2(ahead[2], ahead[0]) + (k % 2 ? 1 : -1) * (0.35 + random() * 1.1);
      const out: V3 = [Math.cos(a), 0, Math.sin(a)];
      // 위로 솟았다가 밖으로 처지는 활
      const reach = 0.35 + random() * 0.75;
      const lift = 0.15 + random() * 0.5;
      const arch = Array.from({ length: 7 }, (_, j): V3 => {
        const s = j / 6;
        return [at[0] + out[0] * reach * s, at[1] + lift * Math.sin(s * 2.2) * 1.1, at[2] + out[2] * reach * s];
      });
      twig(tools, arch, Math.min(0.022, radius * 0.5), 0.006, 5);
      for (let j = 2; j < 7; j++) {
        for (let m = 0; m < 2; m++) {
          const b = a + (random() - 0.5) * 2.6;
          // 줄기의 활이 드러나게 가운데는 짧고, 물 쪽 끝으로 갈수록 길게 늘어진다
          const reached = (t - first) / (1 - first);
          const length = (0.22 + random() ** 1.6 * 1.1) * (0.4 + 0.85 * reached);
          strand(tools, arch[j], [Math.cos(b), 0, Math.sin(b)], length, hue);
        }
      }
    }
  });
}

/** 넓은 잎: 가지의 바깥쪽에서 잔가지가 나와 그 끝마다 뭉치가 달린다. `layer`는 가지를 따라 납작하게 눕고, `loose`는 성기고 둥글다 */
function spray(tools: TreeTools, boughs: readonly Bough[], layer: boolean): void {
  const { random, cluster } = tools;
  boughs.forEach((bough, n) => {
    const count = 60;
    const path = sampleBough(bough, count);
    // 한 뿌리에서 난 가는 줄기들은 아랫도리를 비워 부챗살이 보이게 한다
    const slim = boughs[0].thick[0] < 0.15;
    const first = n === 0 || slim ? 0.62 : layer ? 0.38 : 0.42;
    const sites = slim ? 8 : layer ? (n === 0 ? 10 : 11) : n === 0 ? 15 : 12;
    for (let k = 0; k < sites; k++) {
      const t = first + (1 - first) * ((k + 1) / sites);
      const i = Math.min(count, Math.round(t * count));
      const { at, radius } = path[i];
      const back = path[i - 1].at;
      const a = Math.atan2(at[2] - back[2], at[0] - back[0]) + (k % 2 ? 1 : -1) * (0.5 + random() * 1.0);
      const tipped = k === sites - 1;
      const reach = tipped ? 0.08 : layer ? 0.3 + random() * 0.35 : 0.3 + random() * 0.45;
      const rise = layer ? 0.08 + random() * 0.08 : 0.05 + random() * 0.4;
      const tip: V3 = [at[0] + Math.cos(a) * reach, at[1] + rise, at[2] + Math.sin(a) * reach];
      twig(tools, [0, 0.35, 0.7, 1].map((s): V3 => [at[0] + (tip[0] - at[0]) * s, at[1] + rise * Math.sin(s * 1.57), at[2] + (tip[2] - at[2]) * s]), Math.min(0.02, radius * 0.6), 0.006, 5);
      if (layer) cluster(tip, 0.36 + random() * 0.14, 84, 0.21, 0.3);
      else cluster(tip, 0.3 + random() * 0.16, 62, 0.24, 0.72);
    }
  });
}

/** 나무 한 그루: 뼈대를 따라 껍질을 두르고, 자란 모양에 맞는 잎을 단다 */
export function growTree(tools: TreeTools, boughs: readonly Bough[], leaf: 'willow' | 'layer' | 'loose', seed: number, hue: V3): void {
  boughs.forEach((bough, n) => barkTube(tools, bough, seed * 3 + n, n === 0));
  if (leaf === 'willow') weep(tools, boughs, hue);
  else spray(tools, boughs, leaf === 'layer');
}
