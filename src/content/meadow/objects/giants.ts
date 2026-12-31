import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../../../lib/math/math';
import { MEADOW_CENTER, meadowPoint } from './meadowTerrain';

/**
 * 원경의 거인들. 단순화한 사람 모양(캡슐 마디)의 거인 여럿이 분지 바깥 먼 곳에 불규칙하게 서 있거나 천천히 걸어 다닌다.
 * 안개 너머에서 희미한 실루엣으로만 보이는 것이 의도다 (2026-11-29 사용자 요청).
 * 걷는 거인은 정해진 고리 안을 헤매고, 플레이어에게 너무 다가오지 않는다. 고정 시드로 정하므로 같은 시드면 늘 같다.
 * GPU와 DOM에 의존하지 않는다.
 */
export const GIANTS = {
  count: 7,
  /** 서서 움직이지 않는 거인의 몫 */
  standingShare: 0.3,
  /** 거인이 머무는 고리: 분지 가운데에서의 수평 거리 */
  ring: [232, 330] as const,
  /** 플레이어에게 이보다 가까이 오면 비켜 간다 (수평 거리) */
  keepAway: 150,
  /** 키 범위 */
  height: [85, 165] as const,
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

/** 캡슐 마디 하나: 두 끝점과 끝점마다의 반지름. */
export interface GiantSegment {
  a: Vec3;
  b: Vec3;
  radius: number;
  /** 끝점 b의 반지름 (마디가 가늘어진다) */
  radiusB: number;
}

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

/** 처음 자리. 고리를 고르게 나누지 않고 몫마다 크게 흔들어 불규칙하게 놓는다. */
export function createGiants(): Giant[] {
  const r = random(GIANTS.seed);
  const { count, ring, height, standingShare } = GIANTS;
  return Array.from({ length: count }, (_, i) => {
    const angle = ((i + 0.5 + (r() - 0.5) * 0.9) / count) * Math.PI * 2;
    const distance = ring[0] + (ring[1] - ring[0]) * r();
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
  if (r > ring[1]) desired = toCenter;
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

/**
 * 거인의 몸을 캡슐 마디로: 골반·가슴, 머리, 목, 두 다리(허벅지·정강이·발), 두 팔(어깨·위팔·아래팔·손).
 * 걷는 거인은 다리와 팔을 엇갈려 흔들고 몸이 오르내린다. 서 있는 거인은 `time`에 따라 아주 천천히 흔들린다.
 */
export function giantSegments(giant: Giant, time: number): GiantSegment[] {
  const H = giant.height;
  const base = meadowPoint(giant.x, giant.z);
  const up = normalize(sub(base, MEADOW_CENTER));
  const forward = normalize(sub([Math.cos(giant.heading), 0, Math.sin(giant.heading)], scale(up, up[0] * Math.cos(giant.heading) + up[2] * Math.sin(giant.heading))));
  const right = cross(forward, up);
  const at = (f: number, u: number, s: number): Vec3 => add(base, add(scale(forward, f), add(scale(up, u), scale(right, s))));
  /** 다리·팔이 매달린 점에서 앞으로 `angle`만큼 흔든 방향으로 `length` 뻗은 점 */
  const swing = (from: Vec3, angle: number, length: number): Vec3 =>
    add(from, add(scale(forward, Math.sin(angle) * length), scale(up, -Math.cos(angle) * length)));

  const phase = giant.walking ? giant.phase : 0;
  const sway = giant.walking ? 0 : 0.03 * Math.sin(time * 0.3 + giant.wander[1]);
  const bob = giant.walking ? Math.abs(Math.sin(phase)) * 0.015 * H : 0;
  const segments: GiantSegment[] = [];
  /** 굵기가 `from`에서 `to`로 바뀌는 마디 (키의 몫) */
  const limb = (a: Vec3, b: Vec3, from: number, to = from) => segments.push({ a, b, radius: from * H, radiusB: to * H });

  // 앞으로 굽은 몸, 작은 머리, 무릎까지 늘어진 팔
  const pelvis = at(0, 0.5 * H + bob, 0);
  const waist = at((0.012 + sway * 0.5) * H, 0.62 * H + bob, 0);
  const chest = at((0.035 + sway) * H, 0.765 * H + bob, 0);
  const neck = at((0.06 + sway * 1.2) * H, 0.845 * H + bob, 0);
  const jaw = at((0.092 + sway * 1.5) * H, 0.895 * H + bob, 0);
  const crown = at((0.082 + sway * 1.6) * H, 0.937 * H + bob, 0);
  limb(pelvis, waist, 0.082, 0.066);
  limb(waist, chest, 0.066, 0.1);
  limb(jaw, crown, 0.034, 0.044);
  limb(chest, neck, 0.06, 0.028);
  limb(neck, jaw, 0.028, 0.03);

  for (const side of [-1, 1]) {
    const opposite = side > 0 ? 0 : Math.PI;
    const legSwing = giant.walking ? 0.42 * Math.sin(phase + opposite) : 0;
    // 다리가 뒤로 갈 때 무릎이 접힌다.
    const bend = giant.walking ? 0.55 * Math.max(0, Math.sin(phase + opposite - Math.PI / 2)) : 0;
    const hip = at(0, 0.49 * H + bob, side * 0.055 * H);
    const knee = swing(hip, legSwing, 0.24 * H);
    const ankle = swing(knee, legSwing - bend, 0.235 * H);
    limb(hip, knee, 0.058, 0.034);
    limb(knee, ankle, 0.036, 0.02);
    limb(ankle, add(ankle, scale(forward, 0.065 * H)), 0.021, 0.015);

    const armSwing = giant.walking ? -0.3 * Math.sin(phase + opposite) : 0.04 + sway;
    const shoulder = at((0.03 + sway) * H, 0.795 * H + bob, side * 0.125 * H);
    const elbow = add(swing(shoulder, armSwing, 0.21 * H), scale(right, side * 0.02 * H));
    const wrist = swing(elbow, armSwing + 0.2, 0.2 * H);
    const fingers = swing(wrist, armSwing + 0.3, 0.075 * H);
    limb(chest, shoulder, 0.07, 0.042);
    limb(shoulder, elbow, 0.036, 0.023);
    limb(elbow, wrist, 0.024, 0.014);
    limb(wrist, fingers, 0.018, 0.007);
  }
  // 딛은 발이 땅에 닿게 몸을 통째로 내린다 (걸음마다 다리의 높이가 다르다). 발은 물안개 속에 조금 묻힌다
  const heightOf = (p: Vec3) => dot(sub(p, base), up);
  const lowest = Math.min(...segments.flatMap(({ a, b, radius, radiusB }) => [heightOf(a) - radius, heightOf(b) - radiusB]));
  const settle = scale(up, -lowest - 0.01 * H);
  return segments.map((s) => ({ ...s, a: add(s.a, settle), b: add(s.b, settle) }));
}

/** 원경의 거인 무리. `MeadowWorld`가 고정 단계마다 걷게 한다. */
export class Giants {
  readonly list = createGiants();

  step(dt: number, time: number, player: Vec3): void {
    for (const giant of this.list) stepGiant(giant, dt, time, player);
  }

  /** 모든 거인의 캡슐 마디 */
  segments(time: number): GiantSegment[] {
    return this.list.flatMap((giant) => giantSegments(giant, time));
  }
}
