import { CELL, REST_DENSITY, TANK_CELLS } from './tank';
import type { Vec3 } from '../../lib/math/math';

/**
 * 물에 뜨는 고무 오리의 모양과 무게 (docs/content/squareSea.md "고무 오리"). 물과 부딪히는 몸은 둥근 덩이 몇 개를 매끈하게 이은 거리 함수이고,
 * 셰이더(`graphics/gpu/duck.wgsl.ts`)가 같은 숫자를 쓴다. 길이는 오리 단위이며 부리가 +x, 머리가 +y다. GPU와 DOM에 의존하지 않는다.
 */

/** 오리 단위 1의 길이 (m). 부리에서 꼬리까지는 약 1.25 단위다 */
export const DUCK_SIZE = 0.4;
/** 오리 단위 1이 몇 칸인가 */
export const DUCK_CELLS = DUCK_SIZE / CELL;

export interface Lump {
  readonly center: Vec3;
  readonly radii: Vec3;
  /** 앞의 덩이들과 이어지는 자리의 둥글기 */
  readonly blend: number;
}

/** 몸을 이루는 덩이: 몸통, 가슴, 꼬리 둘, 머리 */
export const DUCK_LUMPS: readonly Lump[] = [
  { center: [-0.03, 0, 0], radii: [0.46, 0.3, 0.35], blend: 0 },
  { center: [0.17, 0.05, 0], radii: [0.28, 0.28, 0.28], blend: 0.12 },
  { center: [-0.41, 0.13, 0], radii: [0.15, 0.1, 0.14], blend: 0.18 },
  { center: [-0.53, 0.225, 0], radii: [0.085, 0.045, 0.075], blend: 0.14 },
  { center: [0.24, 0.47, 0], radii: [0.235, 0.23, 0.225], blend: 0.1 },
];
/** 무게 중심: 바닥에 추를 넣은 것처럼 낮아서 뒤집혀도 다시 선다 */
export const DUCK_HEAVY: Vec3 = [0, -0.12, 0];
/** 몸을 모두 감싸는 공 (부리까지) */
export const DUCK_BOUND = { center: [0.02, 0.18, 0] as Vec3, radius: 0.74 } as const;
/** 벽과 바닥에 부딪히는 자리를 재는 공들 */
export const DUCK_BUMPERS: readonly { readonly center: Vec3; readonly radius: number }[] = [
  { center: [0.1, -0.01, 0.05], radius: 0.29 },
  { center: [0.1, -0.01, -0.05], radius: 0.29 },
  { center: [-0.17, -0.01, 0.05], radius: 0.28 },
  { center: [-0.17, -0.01, -0.05], radius: 0.28 },
  { center: [0.24, 0.47, 0], radius: 0.235 },
  { center: [0.6, 0.45, 0], radius: 0.06 },
  { center: [-0.54, 0.225, 0], radius: 0.06 },
];

/** 시작할 때: 물기둥 맞은편의 빈 바닥에 앉아 첫 물결을 기다린다 (칸, 도) */
export const DUCK_START = { at: [TANK_CELLS[0] * 0.74, (0.3 + DUCK_HEAVY[1]) * DUCK_CELLS + 0.05, TANK_CELLS[2] * 0.55] as Vec3, turnDegrees: -125 } as const;

/** 몸 겉까지의 거리 (오리 단위, 안쪽이 음수) */
export function duckSolid(p: Vec3): number {
  let d = Infinity;
  for (const { center, radii, blend } of DUCK_LUMPS) {
    const q = p.map((v, a) => (v - center[a]) / radii[a]);
    const k = Math.hypot(...q);
    const e = (k * (k - 1)) / Math.max(1e-6, Math.hypot(...q.map((v, a) => v / radii[a])));
    const h = blend > 0 ? Math.max(0, blend - Math.abs(d - e)) / blend : 0;
    d = Math.min(d, e) - h * h * blend * 0.25;
  }
  return d;
}

/** 몸의 부피(칸³)와, 무게 1에 대한 세 축의 관성 (칸², 무게 중심 둘레). 속이 고르게 찬 것으로 센다 */
export function duckBulk(step = 0.02): { readonly volume: number; readonly inertia: Vec3 } {
  let count = 0;
  const sum = [0, 0, 0];
  for (let x = -0.7; x < 0.6; x += step)
    for (let y = -0.34; y < 0.74; y += step)
      for (let z = -0.38; z < 0.38; z += step) {
        if (duckSolid([x, y, z]) > 0) continue;
        count++;
        const r = [x - DUCK_HEAVY[0], y - DUCK_HEAVY[1], z - DUCK_HEAVY[2]];
        for (let a = 0; a < 3; a++) sum[a] += r[(a + 1) % 3] ** 2 + r[(a + 2) % 3] ** 2;
      }
  const scale = DUCK_CELLS ** 2 / count;
  return { volume: count * (step * DUCK_CELLS) ** 3, inertia: [sum[0] * scale, sum[1] * scale, sum[2] * scale] };
}

/** 오리의 무게 (입자 수). `weight`는 같은 부피의 물에 견준 무게로, 그만큼 물에 잠긴다 */
export const duckMass = (volume: number, weight: number): number => volume * REST_DENSITY * weight;
