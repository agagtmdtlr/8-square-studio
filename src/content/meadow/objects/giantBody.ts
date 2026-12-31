import type { Vec3 } from '../../../lib/math/math';

/**
 * 거인의 몸: 뼈와 근육 덩어리(타원체·끝이 가는 마디)를 부드럽게 이어 붙인 거리장을 한 번 메시로 뜬다 (surface nets).
 * 키 1, 발바닥이 y 0, 앞이 +z, 팔을 늘어뜨리고 곧게 선 자세다. 자세는 정점 셰이더가 관절마다 굽혀 만든다 (`GIANT_JOINTS`, `meadow.giant`).
 * 몸은 좌우가 같아 옆(x)은 절댓값으로 잰다. 갈비·힘줄 같은 잔 결은 셰이더가 쉬는 자세의 자리로 새긴다.
 * GPU와 DOM에 의존하지 않는다.
 */

/** 쉬는 자세의 관절 자리 (키의 몫). 굽힘은 모두 옆 축 둘레다 */
export const GIANT_JOINTS = {
  hip: 0.5,
  knee: 0.265,
  ankle: 0.04,
  /** 엉덩이와 발목의 옆 자리 */
  hipSide: 0.05,
  ankleSide: 0.058,
  /** 발가락이 꺾이는 앞쪽 자리 (z) */
  toe: 0.055,
  shoulder: 0.795,
  elbow: 0.6,
  neck: 0.86,
  waist: 0.56,
};

/** `Math.hypot`은 이 많은 셈에 느리다 */
const norm = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);

/** 덩어리 하나: 거리와 이웃에 녹는 폭 `k`. `cut`이면 파낸다 */
interface Lump {
  readonly k: number;
  readonly cut?: boolean;
  distance(x: number, y: number, z: number): number;
}

const ellipsoid = (c: Vec3, r: Vec3, k: number, cut = false): Lump => ({
  k,
  cut,
  distance(x, y, z) {
    const px = (x - c[0]) / r[0];
    const py = (y - c[1]) / r[1];
    const pz = (z - c[2]) / r[2];
    const k0 = norm(px, py, pz);
    const k1 = norm(px / r[0], py / r[1], pz / r[2]);
    return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
  },
});

/** 두 끝의 굵기가 다른 마디 */
const limb = (a: Vec3, b: Vec3, from: number, to: number, k: number): Lump => {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const inverse = 1 / (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
  return {
    k,
    distance(x, y, z) {
      const px = x - a[0];
      const py = y - a[1];
      const pz = z - a[2];
      const t = Math.max(0, Math.min(1, (px * d[0] + py * d[1] + pz * d[2]) * inverse));
      return norm(px - d[0] * t, py - d[1] * t, pz - d[2] * t) - (from + (to - from) * t);
    },
  };
};

const LUMPS: readonly Lump[] = [
  // 몸통: 골반, 홀쭉한 배, 갈비, 가슴, 어깨뼈, 등줄기 양옆
  ellipsoid([0, 0.515, 0], [0.074, 0.044, 0.046], 0.02),
  ellipsoid([0.056, 0.543, 0.018], [0.02, 0.022, 0.02], 0.018),
  ellipsoid([0, 0.605, 0.004], [0.052, 0.09, 0.036], 0.03),
  ellipsoid([0, 0.725, 0.006], [0.086, 0.1, 0.057], 0.025),
  ellipsoid([0.041, 0.765, 0.05], [0.044, 0.03, 0.017], 0.014),
  ellipsoid([0.052, 0.758, -0.046], [0.03, 0.05, 0.016], 0.014),
  limb([0.017, 0.56, -0.034], [0.022, 0.74, -0.05], 0.014, 0.012, 0.012),
  ellipsoid([0.041, 0.482, -0.026], [0.037, 0.05, 0.029], 0.022),
  // 빗장뼈, 목덜미에서 어깨로 내려오는 근육, 목
  limb([0.008, 0.812, 0.047], [0.112, 0.822, 0.008], 0.008, 0.009, 0.008),
  limb([0, 0.868, 0.002], [0.1, 0.812, -0.012], 0.02, 0.026, 0.026),
  limb([0, 0.81, 0], [0, 0.905, 0.03], 0.03, 0.023, 0.016),
  limb([0.022, 0.905, 0.022], [0.009, 0.82, 0.045], 0.007, 0.007, 0.008),
  // 길쭉한 머리: 두개골, 턱, 눈두덩, 우묵한 눈
  ellipsoid([0, 0.948, 0.026], [0.032, 0.045, 0.04], 0.012),
  ellipsoid([0, 0.914, 0.048], [0.019, 0.024, 0.021], 0.014),
  ellipsoid([0.014, 0.953, 0.058], [0.015, 0.006, 0.01], 0.008),
  ellipsoid([0, 0.936, 0.068], [0.006, 0.014, 0.007], 0.007),
  ellipsoid([0.0145, 0.941, 0.067], [0.009, 0.008, 0.01], 0.006, true),
  // 팔: 어깨, 위팔과 두 갈래 근육, 팔꿈치, 아래팔
  ellipsoid([0.124, 0.797, -0.002], [0.033, 0.042, 0.034], 0.018),
  limb([0.13, 0.785, 0], [0.155, 0.6, -0.004], 0.022, 0.016, 0.014),
  ellipsoid([0.142, 0.695, 0.012], [0.017, 0.05, 0.016], 0.012),
  ellipsoid([0.146, 0.7, -0.015], [0.016, 0.055, 0.014], 0.012),
  ellipsoid([0.156, 0.6, -0.01], [0.017, 0.016, 0.015], 0.008),
  limb([0.155, 0.6, 0], [0.175, 0.415, 0.01], 0.017, 0.0105, 0.012),
  ellipsoid([0.163, 0.54, 0.006], [0.018, 0.045, 0.02], 0.014),
  // 손: 손바닥과 긴 손가락 넷, 엄지
  ellipsoid([0.179, 0.388, 0.013], [0.0105, 0.03, 0.021], 0.01),
  ...[-0.005, 0.007, 0.019, 0.03].map((z, i) => limb([0.18, 0.37, z], [0.186, 0.292 + 0.01 * Math.abs(i - 1.6), z * 1.5 + 0.004], 0.0066, 0.0048, 0.003)),
  limb([0.174, 0.395, 0.03], [0.17, 0.342, 0.052], 0.0072, 0.0052, 0.005),
  // 다리: 넓적다리와 앞뒤 근육, 무릎뼈, 정강이, 장딴지, 복사뼈, 발
  limb([0.05, 0.5, 0], [0.058, 0.265, 0.003], 0.041, 0.022, 0.02),
  ellipsoid([0.063, 0.4, 0.016], [0.03, 0.095, 0.028], 0.016),
  ellipsoid([0.043, 0.325, 0.02], [0.016, 0.035, 0.016], 0.012),
  ellipsoid([0.055, 0.375, -0.019], [0.026, 0.09, 0.022], 0.014),
  ellipsoid([0.058, 0.266, 0.021], [0.0165, 0.02, 0.012], 0.008),
  limb([0.058, 0.265, 0], [0.058, 0.045, -0.006], 0.021, 0.0115, 0.014),
  limb([0.056, 0.245, 0.016], [0.058, 0.06, 0.005], 0.008, 0.007, 0.01),
  ellipsoid([0.062, 0.195, -0.017], [0.021, 0.052, 0.019], 0.012),
  ellipsoid([0.049, 0.185, -0.014], [0.016, 0.046, 0.017], 0.01),
  ellipsoid([0.058, 0.046, -0.004], [0.018, 0.01, 0.011], 0.008),
  limb([0.058, 0.02, -0.024], [0.063, 0.014, 0.062], 0.017, 0.012, 0.016),
  ...[-0.013, -0.004, 0.005, 0.014].map((dx) => limb([0.063 + dx, 0.012, 0.06], [0.065 + dx * 1.35, 0.008, 0.088 - Math.abs(dx + 0.013) * 0.6], 0.0075, 0.006, 0.004)),
];

/** 차례대로 부드럽게 더하거나 파낸 거리 */
function blend(lumps: readonly Lump[], x: number, y: number, z: number): number {
  let d = 1;
  for (const lump of lumps) {
    const e = lump.distance(x, y, z);
    if (lump.cut) {
      const h = Math.max(0, lump.k - Math.abs(d + e)) / lump.k;
      d = Math.max(d, -e) + (h * h * lump.k) / 4;
    } else {
      const h = Math.max(0, lump.k - Math.abs(d - e)) / lump.k;
      d = Math.min(d, e) - (h * h * lump.k) / 4;
    }
  }
  return d;
}

const BOTTOM = -0.02;
const BACK = -0.1;
const SIZE: Vec3 = [0.48, 1.04, 0.22];
const BLOCK = 8;

/** 몸의 꼭짓점 (자리·법선)과 색인. `cell`은 격자 한 칸 (키의 몫) */
export function giantBodyArrays(cell = 0.005): { positions: Float32Array; normals: Float32Array; indices: Uint32Array } {
  const [nx, ny, nz] = SIZE.map((s) => Math.ceil(s / cell / BLOCK / 2 - 1e-6) * BLOCK * 2 + 1);
  // 옆은 가운데가 0이라 왼쪽 반만 재고 오른쪽에 비춘다
  const LOW: Vec3 = [-((nx - 1) / 2) * cell, BOTTOM, BACK];
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const field = new Float32Array(nx * ny * nz).fill(1);
  // 여덟 칸 덩이마다 표면이 지날 만한 곳만, 가까운 덩어리만 모아 잰다
  const reach = BLOCK * cell * 0.87;
  const nearOf = new Map<number, readonly Lump[]>();
  const blockOf = (i: number, j: number, k: number) => at(i - (i % BLOCK), j - (j % BLOCK), k - (k % BLOCK));
  for (let bk = 0; bk < nz - 1; bk += BLOCK)
    for (let bj = 0; bj < ny - 1; bj += BLOCK)
      for (let bi = 0; bi < (nx - 1) / 2; bi += BLOCK) {
        const c = [bi, bj, bk].map((b, axis) => LOW[axis] + (b + BLOCK / 2) * cell);
        const near = LUMPS.filter((l) => l.distance(Math.abs(c[0]), c[1], c[2]) < reach * 1.4 + l.k);
        if (!near.some((l) => !l.cut)) continue;
        nearOf.set(at(bi, bj, bk), near);
        nearOf.set(at(nx - 1 - BLOCK - bi, bj, bk), near);
        for (let k = bk; k <= bk + BLOCK; k++)
          for (let j = bj; j <= bj + BLOCK; j++)
            for (let i = bi; i <= bi + BLOCK; i++) field[at(i, j, k)] = field[at(nx - 1 - i, j, k)] = blend(near, Math.abs(LOW[0] + i * cell), LOW[1] + j * cell, LOW[2] + k * cell);
      }

  const vertexOf = new Int32Array(field.length).fill(-1);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const steps = [1, nx, nx * ny];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const o = at(i, j, k);
        let inside = 0;
        for (let c = 0; c < 8; c++) if (field[o + (c & 1) + (c & 2 ? nx : 0) + (c & 4 ? nx * ny : 0)] < 0) inside++;
        if (inside === 0 || inside === 8) continue;
        // 칸의 모서리 열둘에서 표면이 지나는 자리의 평균
        const sum = [0, 0, 0];
        let crossings = 0;
        for (let axis = 0; axis < 3; axis++) {
          const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
          for (let c = 0; c < 4; c++) {
            const start = o + (c & 1 ? steps[u] : 0) + (c & 2 ? steps[v] : 0);
            const [a, b] = [field[start], field[start + steps[axis]]];
            if (a < 0 === b < 0) continue;
            sum[axis] += a / (a - b);
            sum[u] += c & 1;
            sum[v] += c >> 1;
            crossings++;
          }
        }
        const p = [i, j, k].map((g, axis) => LOW[axis] + (g + sum[axis] / crossings) * cell);
        const e = cell * 0.5;
        const near = nearOf.get(blockOf(i, j, k)) ?? LUMPS;
        const d = (dx: number, dy: number, dz: number) => blend(near, Math.abs(p[0] + dx), p[1] + dy, p[2] + dz);
        const n = [d(e, 0, 0) - d(-e, 0, 0), d(0, e, 0) - d(0, -e, 0), d(0, 0, e) - d(0, 0, -e)];
        const length = norm(n[0], n[1], n[2]) || 1;
        vertexOf[o] = positions.length / 3;
        positions.push(p[0], p[1], p[2]);
        normals.push(n[0] / length, n[1] / length, n[2] / length);
      }
  // 표면이 지나는 격자 모서리마다 둘레 네 칸을 잇는다
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const o = at(i, j, k);
        for (let axis = 0; axis < 3; axis++) {
          const inside = field[o] < 0;
          if (inside === field[o + steps[axis]] < 0) continue;
          const [u, v] = [steps[(axis + 1) % 3], steps[(axis + 2) % 3]];
          const [a, b, c, d] = [vertexOf[o - u - v], vertexOf[o - v], vertexOf[o], vertexOf[o - u]];
          if (a < 0 || b < 0 || c < 0 || d < 0) continue;
          if (inside) indices.push(a, b, c, a, c, d);
          else indices.push(a, c, b, a, d, c);
        }
      }
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices) };
}
