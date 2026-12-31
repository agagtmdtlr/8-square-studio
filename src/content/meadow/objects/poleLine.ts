import type { Vec3 } from '../../../lib/math/math';
import { FOLD_DIRECTION, meadowPoint } from './meadowTerrain';

/**
 * 초원을 가로지르는 길과 전봇대 줄. 땅이 접히는 쪽으로 곧게 뻗어, 말려 올라간 땅을 타고 머리 위에 거꾸로 매달린 데까지 이어진다.
 * 크기를 아는 것이 휜 땅에 서 있어야 휜 정도와 넓이가 읽힌다 (2026-12-31 사용자 요청: 초원의 광활함을 지형의 왜곡으로).
 * GPU와 DOM에 의존하지 않는다. 길의 모양은 셰이더도 같은 식으로 쓴다 (`graphics/gpu/terrainShader.ts`의 `landRoad`).
 */
export const ROAD = {
  /** 접히는 줄을 따라 잰 길 가운데의 자리와 굽이 [폭, 파수, 위상] */
  offset: 15,
  bends: [
    [9, 0.0105, 0.4],
    [2.5, 0.031, 2.1],
  ] as const,
  halfWidth: 2.9,
};

export const POLES = {
  /** 접히는 쪽으로 처음과 끝, 사이 */
  from: -210,
  to: 1240,
  spacing: 34,
  /** 길 가운데에서 떨어진 거리 */
  beside: 6.5,
  height: 10.5,
  /** 가로대의 반 폭과 높이 (키의 몫) */
  arm: 1.5,
  armAt: 0.93,
  /** 전선이 가운데에서 처지는 깊이 */
  sag: 1.5,
};

/** 접히는 쪽으로 `u`만큼 간 곳에서 길 가운데 (접히는 줄을 따라 잰 자리) */
export function roadAcross(u: number): number {
  return ROAD.bends.reduce((v, [width, k, phase]) => v + width * Math.sin(u * k + phase), ROAD.offset);
}

/** 접히는 쪽 `u`, 접히는 줄 `v`의 수평 좌표 */
export const foldPoint = (u: number, v: number): [number, number] => {
  const [fx, fz] = FOLD_DIRECTION;
  return [u * fx - v * fz, u * fz + v * fx];
};

export interface Pole {
  /** 밑동과 꼭대기 */
  base: Vec3;
  top: Vec3;
  /** 가로대 양 끝 */
  arms: [Vec3, Vec3];
}

/** 수평 좌표에서 땅에 수직으로 `lift`만큼 띄우되, 전봇대는 조금씩 기운다 */
export function createPoles(): Pole[] {
  const poles: Pole[] = [];
  const { from, to, spacing, beside, height, arm, armAt } = POLES;
  for (let u = from, i = 0; u <= to; u += spacing, i++) {
    const v = roadAcross(u) + beside;
    const lean = [Math.sin(i * 2.3) * 0.5, Math.cos(i * 3.7) * 0.5];
    const at = (across: number, lift: number): Vec3 => {
      const k = Math.max(0, lift) / height;
      const [x, z] = foldPoint(u + lean[0] * k, v + lean[1] * k + across);
      return meadowPoint(x, z, lift);
    };
    poles.push({ base: at(0, -0.6), top: at(0, height), arms: [at(-arm, height * armAt), at(arm, height * armAt)] });
  }
  return poles;
}

/** 이웃 전봇대를 잇는 처진 전선들 (점들의 줄). 전봇대가 선 땅의 위쪽을 기준으로 처진다 */
export function poleWires(poles: readonly Pole[], segments = 6): Vec3[][] {
  const wires: Vec3[][] = [];
  for (let i = 0; i + 1 < poles.length; i++) {
    const [p, q] = [poles[i], poles[i + 1]];
    for (const side of [0, 1] as const) {
      const [a, b] = [p.arms[side], q.arms[side]];
      const down = [0, 1, 2].map((k) => (p.base[k] - p.top[k] + q.base[k] - q.top[k]) / 2 / POLES.height);
      const points: Vec3[] = [];
      for (let s = 0; s <= segments; s++) {
        const t = s / segments;
        const sag = 4 * t * (1 - t) * POLES.sag;
        points.push([0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t + down[k] * sag) as unknown as Vec3);
      }
      wires.push(points);
    }
  }
  return wires;
}
