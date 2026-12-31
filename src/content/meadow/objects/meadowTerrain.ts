import type { Vec3 } from '../../../lib/math/math';
import type { Ground } from '../../../lib/physics/collision';

/**
 * 잔디로 덮인 끝없는 초원. 아주 큰 구(반지름 `curvature`)의 꼭대기를 땅으로 써서 캐릭터 물리와 카메라를 그대로 쓴다.
 * 높이는 수평 좌표 (x, z)의 함수이고, 같은 함수를 잔디·땅 셰이더가 WGSL로 쓴다 (`graphics/gpu/terrainShader.ts`가 아래 값으로 셰이더를 짓는다).
 *
 * 땅은 움직이지 않는다 (2026-12-31 사용자 요청: 파도처럼 움직이는 땅을 빼고 지형을 왜곡해 광활함을 보인다). 대신 먼 땅이 휜다:
 * - `bowl`: 멀어질수록 땅이 천천히 들려, 지평선 너머로 가려질 먼 초원까지 눈에 들어온다.
 * - `farWaves`: 걸을 수 있는 곳 밖에서 커지는 크고 단순한 굴곡.
 * - `fold`: 한쪽 땅이 멈춘 물마루처럼 말려 올라가 머리 위 구름 속까지 이어진다. 걸을 수 있는 곳은 접히는 줄 앞이라 물리는 접힘을 모른다.
 */
export const MEADOW = {
  /** 땅으로 쓰는 구의 반지름. 중심은 (0, -curvature, 0)이라 원점이 땅 위 시작 지점이다. */
  curvature: 4000,
  /** 완만한 언덕을 만드는 평면 물결: [높이, x 파수, z 파수, 위상] */
  waves: [
    [3.2, 0.031, 0.014, 0.3],
    [2.4, -0.017, 0.036, 1.7],
    [0.9, 0.083, -0.061, 2.4],
    [0.5, 0.05, 0.11, 0.9],
    [0.22, -0.16, 0.12, 4.1],
    [0.12, 0.21, 0.27, 2.2],
  ] as const,
  /** 먼 땅의 큰 굴곡 (같은 꼴). `farRange` 사이에서 0 → 제 높이로 커진다 */
  farWaves: [
    [15, 0.017, 0.007, 0.9],
    [12, -0.008, 0.0195, 3.6],
    [6, 0.029, -0.023, 5.1],
  ] as const,
  farRange: [215, 520] as const,
  /** 들리는 먼 땅: `start`에서 시작해 `bend`(1/거리)로 휘고, `width`쯤에서 곧은 비탈이 된다 */
  bowl: { start: 60, bend: 0.0014, width: 700 },
  /**
   * 말려 올라가는 땅. `heading`(수평 각도, 라디안. -π/2가 처음 바라보는 -Z) 쪽으로 `start`를 넘으면 원호로 휜다.
   * 접히는 줄을 따라 가운데에서 `across`만큼 멀어지며 [가운데, 끝] 값으로 풀린다: `radius` 원호 반지름, `angle` 다 휘었을 때의 기울기(라디안. π면 뒤집힌 천장).
   * 줄을 넘어 `blend`까지는 평평한 땅의 자리와 섞어 이음매가 없다.
   */
  fold: { heading: -2.45, start: 250, radius: [300, 760] as const, angle: [2.86, 0.4] as const, across: [180, 1050] as const, blend: 60 },
  /** 캐릭터가 갈 수 있는 수평 반지름 */
  bound: 220,
};

export const MEADOW_CENTER: Vec3 = [0, -MEADOW.curvature, 0];
/** 접히는 쪽 (수평 단위 벡터 x, z) */
export const FOLD_DIRECTION = [Math.cos(MEADOW.fold.heading), Math.sin(MEADOW.fold.heading)] as const;

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** 가운데에서 `r`만큼 먼 곳이 들린 높이와 비탈 */
function bowl(r: number): [height: number, slope: number] {
  const { start, bend, width } = MEADOW.bowl;
  const d = Math.max(0, r - start);
  const k = 1 + d / width;
  return [(0.5 * bend * d * d) / k, (0.5 * bend * d * (2 + d / width)) / (k * k)];
}

/** 굴곡만의 높이 (들림 빼고) */
function relief(x: number, z: number): number {
  let h = 0;
  for (const [amplitude, kx, kz, phase] of MEADOW.waves) h += amplitude * Math.sin(kx * x + kz * z + phase);
  const far = smoothstep(MEADOW.farRange[0], MEADOW.farRange[1], Math.hypot(x, z));
  if (far > 0) for (const [amplitude, kx, kz, phase] of MEADOW.farWaves) h += far * amplitude * Math.sin(kx * x + kz * z + phase);
  return h;
}

/** 수평 좌표 (x, z)의 땅 높이 (구 표면 위로). 접히는 줄 앞에서만 물리 땅과 같다. */
export function meadowHeight(x: number, z: number): number {
  return relief(x, z) + bowl(Math.hypot(x, z))[0];
}

/** 캐릭터가 걷는 땅. 방향의 수평 성분에 구 반지름을 곱해 수평 좌표로 쓴다. */
export const MEADOW_GROUND: Ground = {
  center: MEADOW_CENTER,
  radius: MEADOW.curvature,
  heightAt: (dir) => meadowHeight(dir[0] * MEADOW.curvature, dir[2] * MEADOW.curvature),
};

/** 구 위의 점: 수평 좌표와 구 표면에서의 높이. 큰 구에서 빼면 자릿수를 잃으므로 `R(s - 1) = -Rq / (1 + s)`로 푼다 (셰이더도 같다). */
function onSphere(x: number, z: number, h: number): Vec3 {
  const R = MEADOW.curvature;
  const q = (x * x + z * z) / (R * R);
  const s = Math.sqrt(Math.max(0, 1 - q));
  return [x * (1 + h / R), h * s - (R * q) / (1 + s), z * (1 + h / R)];
}

/**
 * 수평 좌표 (x, z) 땅 위의 점. 땅에 수직으로 `lift`만큼 띄운다. 접히는 줄을 넘으면 휜 땅을 따라 말려 올라간 자리를 준다.
 */
export function meadowPoint(x: number, z: number, lift = 0): Vec3 {
  const [fx, fz] = FOLD_DIRECTION;
  const { start, radius, angle, across } = MEADOW.fold;
  const u = x * fx + z * fz;
  const flat = onSphere(x, z, meadowHeight(x, z) + lift);
  if (u <= start) return flat;
  const v = z * fx - x * fz;
  // 접히는 줄 위의 점에서 시작해 원호를 따라간다
  const bx = fx * start - fz * v;
  const bz = fz * start + fx * v;
  const r = Math.hypot(bx, bz);
  const [height, slope] = bowl(r);
  const base = onSphere(bx, bz, height);
  const a0 = Math.atan(((slope - r / MEADOW.curvature) * start) / r);
  const open = smoothstep(across[0], across[1], Math.abs(v));
  const R = radius[0] + (radius[1] - radius[0]) * open;
  const a1 = angle[0] + (angle[1] - angle[0]) * open;
  const s = u - start;
  const a = Math.min(a0 + s / R, a1);
  const rest = Math.max(0, s - (a1 - a0) * R);
  const h = relief(x, z) + lift;
  const along = R * (Math.sin(a) - Math.sin(a0)) + rest * Math.cos(a) - h * Math.sin(a);
  const rise = R * (Math.cos(a0) - Math.cos(a)) + rest * Math.sin(a) + h * Math.cos(a);
  const k = smoothstep(0, MEADOW.fold.blend, s);
  const curled = [base[0] + fx * along, base[1] + rise, base[2] + fz * along];
  return [flat[0] + (curled[0] - flat[0]) * k, flat[1] + (curled[1] - flat[1]) * k, flat[2] + (curled[2] - flat[2]) * k];
}

/** 수평 반지름 `bound` 밖으로 나간 위치를 안으로 되돌린다. 되돌렸으면 바깥 방향(수평 단위 벡터)을 준다. */
export function keepInside(position: Vec3, bound = MEADOW.bound): { position: Vec3; outward: Vec3 } | null {
  const r = Math.hypot(position[0], position[2]);
  if (r <= bound) return null;
  const k = bound / r;
  return { position: [position[0] * k, position[1], position[2] * k], outward: [position[0] / r, 0, position[2] / r] };
}
