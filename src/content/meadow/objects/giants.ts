import { add, normalize, quatFromUnitVectors, quatMultiply, scale, sub, type Quat, type Vec3 } from '../../../lib/math/math';
import { GIANT_JOINTS } from './giantBody';
import { FOLD_DIRECTION, MEADOW_CENTER, meadowPoint } from './meadowTerrain';

/**
 * 원경의 거인들. 하늘에 닿을 만큼 큰 거인 여럿이 갈 수 있는 곳 바깥에 불규칙하게 서 있거나 천천히 걸어 다닌다.
 * 어깨 위로 갈수록 공기 속에 사라져 머리는 거의 보이지 않는 것이 의도다 (2026-12-31 사용자 요청).
 * 걷는 거인은 정해진 고리 안을 헤매고, 플레이어에게 너무 다가오지 않는다. 고정 시드로 정하므로 같은 시드면 늘 같다.
 * GPU와 DOM에 의존하지 않는다.
 */
export const GIANTS = {
  count: 7,
  /** 서서 움직이지 않는 거인의 몫 */
  standingShare: 0.3,
  /** 거인이 머무는 고리: 분지 가운데에서의 수평 거리 */
  ring: [330, 520] as const,
  /** 말려 올라가는 쪽으로는 이보다 멀리 가지 않는다 (접히는 비탈 아래쪽까지만 오른다) */
  foldLimit: 380,
  /** 플레이어에게 이보다 가까이 오면 비켜 간다 (수평 거리) */
  keepAway: 180,
  /** 키 범위 */
  height: [290, 450] as const,
  /** 걷는 빠르기 = 키 × 이 값 (단위/초) */
  speedPerHeight: 0.026,
  /** 보폭 = 키 × 이 값 */
  stridePerHeight: 0.5,
  /** 방향을 바꾸는 가장 빠른 각속도 (라디안/초) */
  maxTurn: 0.12,
  seed: 4417,
};

export interface Giant {
  x: number;
  z: number;
  /** 걷는 방향 (수평 각도, 라디안. 0이 +X) */
  heading: number;
  height: number;
  walking: boolean;
  /** 걸음 주기 (라디안). 걸은 거리로 늘어난다. */
  phase: number;
  /** 헤매는 모양을 정하는 고유 값 */
  wander: [number, number, number];
}

/** 이번 순간의 거인: 그림이 쓰는 자리와 자세 */
export interface GiantPose {
  /** 두 발 사이의 땅. 딛은 발이 땅에 닿게 이미 내렸다 */
  readonly base: Vec3;
  readonly height: number;
  /** 몸의 회전 (앞 +z, 위 +y) */
  readonly rotation: Quat;
  /** 걸음 주기 */
  readonly phase: number;
  /** 걷는 크기 (0 서 있음, 1 걸음) */
  readonly stride: number;
  /** 서 있을 때 천천히 기우는 몸 (라디안) */
  readonly sway: number;
  /** 몸집과 얼룩을 가르는 고유 값 0~1 */
  readonly seed: number;
}

/** 걸음새 (라디안). 정점 셰이더가 같은 식으로 관절을 굽힌다 */
export const GIANT_GAIT = { leg: 0.42, knee: 0.55, arm: 0.3, armRest: 0.05, elbow: 0.2, lean: 0.07, twist: 0.09 };

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 각 차이를 -π~π로 */
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** 그 방향으로 거인이 갈 수 있는 가장 먼 거리 */
export function giantReach(angle: number): number {
  const toFold = Math.cos(angle) * FOLD_DIRECTION[0] + Math.sin(angle) * FOLD_DIRECTION[1];
  return toFold > 0 ? Math.min(GIANTS.ring[1], GIANTS.foldLimit / toFold) : GIANTS.ring[1];
}

/** 처음 자리. 고리를 고르게 나누지 않고 몫마다 크게 흔들어 불규칙하게 놓는다. */
export function createGiants(): Giant[] {
  const r = random(GIANTS.seed);
  const { count, ring, height, standingShare } = GIANTS;
  return Array.from({ length: count }, (_, i) => {
    const angle = ((i + 0.5 + (r() - 0.5) * 0.9) / count) * Math.PI * 2;
    const distance = ring[0] + (giantReach(angle) - ring[0]) * r();
    return {
      x: Math.cos(angle) * distance,
      z: Math.sin(angle) * distance,
      heading: r() * Math.PI * 2,
      height: height[0] + (height[1] - height[0]) * r(),
      walking: r() >= standingShare,
      phase: r() * Math.PI * 2,
      wander: [0.05 + 0.08 * r(), r() * Math.PI * 2, 0.4 + 0.5 * r()],
    };
  });
}

/** 거인 하나를 `dt`초 걷게 한다. 고리를 벗어나거나 플레이어에게 다가가면 방향을 튼다. */
export function stepGiant(giant: Giant, dt: number, time: number, player: Vec3): void {
  if (!giant.walking) return;
  const { ring, keepAway, maxTurn, speedPerHeight, stridePerHeight } = GIANTS;
  const [frequency, offset, amount] = giant.wander;
  // 헤매기: 원하는 방향이 천천히 이리저리 흔들린다.
  let desired = giant.heading + amount * Math.sin(time * frequency + offset);
  const r = Math.hypot(giant.x, giant.z);
  const toCenter = Math.atan2(-giant.z, -giant.x);
  if (r > giantReach(toCenter + Math.PI)) desired = toCenter;
  else if (r < ring[0]) desired = toCenter + Math.PI;
  const px = giant.x - player[0];
  const pz = giant.z - player[2];
  if (Math.hypot(px, pz) < keepAway) desired = Math.atan2(pz, px);
  const turn = Math.max(-maxTurn * dt, Math.min(maxTurn * dt, wrapAngle(desired - giant.heading)));
  giant.heading = wrapAngle(giant.heading + turn);

  const distance = giant.height * speedPerHeight * dt;
  giant.x += Math.cos(giant.heading) * distance;
  giant.z += Math.sin(giant.heading) * distance;
  // 한 주기(2π)에 두 걸음을 딛는다.
  giant.phase += (Math.PI * distance) / (giant.height * stridePerHeight);
}

/** 한쪽 다리의 굽힘: 엉덩이에서 앞으로 흔든 각과 무릎이 접힌 각. `side`는 -1 왼쪽, 1 오른쪽 */
export function legAngles(phase: number, stride: number, side: number): { hip: number; knee: number } {
  const p = phase + (side > 0 ? 0 : Math.PI);
  // 다리가 뒤로 갈 때 무릎이 접힌다
  return { hip: stride * GIANT_GAIT.leg * Math.sin(p), knee: stride * GIANT_GAIT.knee * Math.max(0, -Math.cos(p)) };
}

/** 발목이 쉬는 자세보다 들린 높이 (키의 몫) */
export function ankleLift(phase: number, stride: number, side: number): number {
  const { hip, knee } = legAngles(phase, stride, side);
  const { hip: h, knee: k, ankle: a } = GIANT_JOINTS;
  return (h - k) * (1 - Math.cos(hip)) + (k - a) * (1 - Math.cos(hip - knee));
}

/** 거인의 자리와 자세. 걸음마다 다리의 높이가 달라, 딛은 발이 땅에 닿게 몸을 내린다. */
export function giantPose(giant: Giant, time: number): GiantPose {
  const ground = meadowPoint(giant.x, giant.z);
  const up = normalize(sub(ground, MEADOW_CENTER));
  const yaw = Math.PI / 2 - giant.heading;
  const stride = giant.walking ? 1 : 0;
  const drop = Math.min(ankleLift(giant.phase, stride, -1), ankleLift(giant.phase, stride, 1));
  return {
    base: add(ground, scale(up, -(drop + 0.006) * giant.height)),
    height: giant.height,
    rotation: quatMultiply(quatFromUnitVectors([0, 1, 0], up), [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]),
    phase: giant.phase,
    stride,
    sway: giant.walking ? 0 : 0.03 * Math.sin(time * 0.3 + giant.wander[1]),
    seed: giant.wander[1] / (Math.PI * 2),
  };
}

/** 원경의 거인 무리. `MeadowWorld`가 고정 단계마다 걷게 한다. */
export class Giants {
  readonly list = createGiants();

  step(dt: number, time: number, player: Vec3): void {
    for (const giant of this.list) stepGiant(giant, dt, time, player);
  }

  poses(time: number): GiantPose[] {
    return this.list.map((giant) => giantPose(giant, time));
  }
}
