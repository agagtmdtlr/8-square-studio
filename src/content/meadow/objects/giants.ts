import { add, clamp, cross, dot, normalize, quatFromUnitVectors, quatMultiply, quatRotateVec3, scale, sub, type Quat, type Vec3 } from '../../../lib/math/math';
import { GIANT_JOINTS } from './giantBody';
import { FOLD_DIRECTION, MEADOW_CENTER, meadowPoint } from './meadowTerrain';

/**
 * 원경의 거인들. 하늘에 닿을 만큼 큰 거인 여럿이 갈 수 있는 곳 바깥에 불규칙하게 서 있거나 천천히 걸어 다닌다.
 * 어깨 위로 갈수록 공기 속에 사라져 머리는 거의 보이지 않는 것이 의도다 (2026-12-31 사용자 요청).
 * 걷는 거인은 정해진 고리를 따라 돌고, 플레이어에게 너무 다가오지 않는다. 고정 시드로 정하므로 같은 시드면 늘 같다.
 *
 * 걸음은 발이 먼저다: 디딘 발은 땅의 한 자리에 박혀 있고, 뜬 발만 다음 디딜 자리로 옮겨 간다 (`stepGiant`).
 * 자세(`giantPose`)는 두 발목에서 거꾸로 푼다: 두 다리가 닿는 높이로 골반을 내리고, 엉덩이·무릎·발목 각을 IK로 정한다.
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
  /** 거인끼리 비키는 거리 */
  apart: 190,
  /** 키 범위 */
  height: [290, 450] as const,
  /** 걷는 빠르기 = 키 × 이 값 (단위/초) */
  speedPerHeight: 0.04,
  /** 방향을 바꾸는 가장 빠른 각속도 (라디안/초). 디딘 발이 비틀리지 않을 만큼 느리다 */
  maxTurn: 0.06,
  seed: 4417,
};

/** 걸음새. 길이는 키의 몫, 각은 라디안, 때는 한 발의 주기(디딤 0 → 뗌 `stance` → 다시 디딤 1)의 몫 */
export const GIANT_GAIT = {
  /** 한 걸음의 길이 */
  step: 0.34,
  /** 땅에 붙어 있는 몫. 0.5를 넘는 만큼 두 발이 함께 딛는다 */
  stance: 0.63,
  /** 가운데에서 발까지의 옆 거리 */
  width: 0.05,
  /** 뜬 발의 높이 */
  lift: 0.045,
  /** 발끝으로 밀 때와 뒤꿈치로 디딜 때 발의 기울기 */
  toeOff: 0.75,
  heelStrike: 0.3,
  /** 정강이가 발등 쪽으로 기울 수 있는 각. 넘으면 뒤꿈치가 들린다 */
  ankleLimit: 0.45,
  /** 다 편 다리 길이의 몫. 1이면 무릎이 완전히 펴진다 */
  extension: 0.992,
  /** 디딘 뒤 무게가 실려 가라앉는 깊이 */
  sink: 0.012,
  /** 디딘 발 위로 옮겨 가는 골반, 뜬 쪽으로 처지는 각, 앞뒤로 도는 각 */
  shift: 0.02,
  hipDrop: 0.055,
  hipTurn: 0.1,
  /** 골반과 엇갈려 도는 어깨, 흔드는 팔 */
  shoulderTurn: 0.17,
  arm: 0.25,
  armRest: 0.05,
  elbow: 0.2,
  lean: 0.07,
};

/** 땅 위의 발 하나 (수평 자리와 향한 쪽) */
export interface Footprint {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export interface GiantFoot {
  /** -1 왼쪽, 1 오른쪽 (몸의 +x) */
  readonly side: -1 | 1;
  /** 딛고 있는 자리. 떠 있으면 떠난 자리 */
  from: Footprint;
  /** 다음에 디딜 자리 */
  to: Footprint;
  swinging: boolean;
}

export interface Giant {
  x: number;
  z: number;
  /** 걷는 방향 (수평 각도, 라디안. 0이 +X) */
  heading: number;
  height: number;
  walking: boolean;
  /** 걸음 주기 (라디안). 걸은 거리로 늘어난다. 0에서 오른발, π에서 왼발이 디딘다 */
  phase: number;
  /** 헤매는 모양을 정하는 고유 값 */
  wander: [number, number, number];
  /** 고리 안에서 걷는 길 (0 안쪽 ~ 1 바깥쪽) */
  lane: number;
  feet: [GiantFoot, GiantFoot];
}

/** 다리 하나의 관절 각 (라디안) */
export interface GiantLeg {
  /** 엉덩이에서 앞으로 흔든 각, 옆으로 벌린 각, 무릎이 접힌 각 */
  readonly hip: number;
  readonly spread: number;
  readonly knee: number;
  /** 정강이에서 본 발: 앞뒤 기울기, 옆 기울기, 도는 각 */
  readonly footPitch: number;
  readonly footRoll: number;
  readonly footYaw: number;
  /** 땅에 남은 발가락이 꺾인 각 */
  readonly toe: number;
  /** 팔을 앞으로 흔든 각 */
  readonly arm: number;
  /** 발목이 있어야 할 자리 (월드) */
  readonly ankle: Vec3;
  /** 발바닥이 닿는 땅과 붙은 정도 (0 떠 있음 ~ 1 디딤) */
  readonly ground: Vec3;
  readonly contact: number;
}

/** 이번 순간의 거인: 그림이 쓰는 자리와 자세 */
export interface GiantPose {
  /** 몸 좌표의 원점 (곧게 선 몸의 발바닥 가운데) */
  readonly base: Vec3;
  readonly height: number;
  /** 골반의 회전 (앞 +z, 위 +y) */
  readonly rotation: Quat;
  readonly legs: readonly [GiantLeg, GiantLeg];
  /** 허리 위: 앞뒤 기울기, 옆 기울기, 도는 각 */
  readonly lean: number;
  readonly tilt: number;
  readonly twist: number;
  /** 몸집과 얼룩을 가르는 고유 값 0~1 */
  readonly seed: number;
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

/** 앞쪽과 옆쪽(몸의 +x)의 수평 방향 */
const directions = (heading: number) => ({ fx: Math.cos(heading), fz: Math.sin(heading), sx: Math.sin(heading), sz: -Math.cos(heading) });

const smooth = (from: number, to: number, x: number): number => {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 몸에서 앞으로 `ahead`, 제 옆으로 벌린 자리 */
function printAt({ x, z, heading, height }: Pick<Giant, 'x' | 'z' | 'heading' | 'height'>, side: number, ahead: number): Footprint {
  const { fx, fz, sx, sz } = directions(heading);
  const across = side * GIANT_GAIT.width * height;
  return { x: x + fx * ahead + sx * across, z: z + fz * ahead + sz * across, heading };
}

/** 한 발의 주기 0~1 (0 디딤) */
export function footCycle(phase: number, side: number): number {
  const u = phase / (Math.PI * 2) + (side > 0 ? 0 : 0.5);
  return u - Math.floor(u);
}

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
    const lane = r();
    const distance = ring[0] + (giantReach(angle) - ring[0]) * lane;
    const turned = r() * Math.PI * 2;
    const tall = height[0] + (height[1] - height[0]) * r();
    const walking = r() >= standingShare;
    const at = {
      x: Math.cos(angle) * distance,
      z: Math.sin(angle) * distance,
      // 걷는 거인은 고리를 따라, 선 거인은 아무 쪽이나 본다
      heading: walking ? wrapAngle(angle + Math.PI / 2) : turned,
      height: tall,
      phase: r() * Math.PI * 2,
    };
    const cycle = 2 * GIANT_GAIT.step * tall;
    const foot = (side: -1 | 1): GiantFoot => {
      if (!walking) {
        const print = printAt(at, side, side * 0.03 * tall);
        return { side, from: print, to: print, swinging: false };
      }
      const u = footCycle(at.phase, side);
      const from = printAt(at, side, (GIANT_GAIT.stance / 2 - u) * cycle);
      const swinging = u >= GIANT_GAIT.stance;
      return { side, from, to: swinging ? printAt(at, side, (1 - u + GIANT_GAIT.stance / 2) * cycle) : from, swinging };
    };
    return { ...at, walking, wander: [0.05 + 0.08 * r(), r() * Math.PI * 2, 0.4 + 0.5 * r()], lane, feet: [foot(-1), foot(1)] };
  });
}

/** 거인 하나를 `dt`초 걷게 한다. 고리를 따라 돌며, 플레이어와 다른 거인을 비켜 간다. */
export function stepGiant(giant: Giant, dt: number, time: number, player: Vec3, others: readonly Giant[] = []): void {
  if (!giant.walking || dt <= 0) return;
  const { ring, keepAway, apart, maxTurn, speedPerHeight } = GIANTS;
  const { step, stance } = GIANT_GAIT;
  const [frequency, offset, amount] = giant.wander;
  const r = Math.hypot(giant.x, giant.z);
  const angle = Math.atan2(giant.z, giant.x);
  // 따라갈 반지름: 제 길에서 천천히 이리저리 벗어난다
  let track = mix(ring[0], giantReach(angle), clamp(giant.lane + 0.35 * amount * Math.sin(time * frequency * 0.5 + offset), 0, 1));
  // 가까운 거인과는 안팎으로 갈라서고, 앞을 막은 거인이 있으면 걸음을 늦춘다
  let pace = 1;
  for (const other of others) {
    const dx = other.x - giant.x;
    const dz = other.z - giant.z;
    const near = Math.hypot(dx, dz);
    if (other === giant || near >= apart) continue;
    track += (r >= Math.hypot(other.x, other.z) ? 1 : -1) * (apart - near) * 2;
    const ahead = (dx * Math.cos(giant.heading) + dz * Math.sin(giant.heading)) / Math.max(near, 1e-3);
    pace = Math.min(pace, 1 - 0.75 * smooth(0.2, 0.8, ahead) * (1 - smooth(apart * 0.55, apart, near)));
  }
  track = clamp(track, ring[0] - 30, giantReach(angle) + 40);
  const playerSide = Math.hypot(player[0], player[2]) * Math.max(0, Math.cos(Math.atan2(player[2], player[0]) - angle));
  track = Math.max(track, playerSide + keepAway);
  const desired = angle + Math.PI / 2 - clamp((track - r) / 110, -0.8, 0.8);
  giant.heading = wrapAngle(giant.heading + clamp(wrapAngle(desired - giant.heading) * 0.5, -maxTurn, maxTurn) * dt);

  const distance = giant.height * speedPerHeight * pace * dt;
  giant.x += Math.cos(giant.heading) * distance;
  giant.z += Math.sin(giant.heading) * distance;
  // 한 주기(2π)에 두 걸음을 딛는다
  const cycle = 2 * step * giant.height;
  giant.phase += (Math.PI * 2 * distance) / cycle;
  for (const foot of giant.feet) {
    const u = footCycle(giant.phase, foot.side);
    if (u < stance) {
      if (foot.swinging) foot.from = foot.to;
      foot.swinging = false;
    } else {
      foot.swinging = true;
      // 디딘 뒤 몸이 그 위를 지나 앞뒤로 고르게 뻗을 자리
      foot.to = printAt(giant, foot.side, (1 - u + stance / 2) * cycle);
    }
  }
}

interface FootFrame {
  readonly ankle: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
  readonly pitch: number;
  readonly ground: Vec3;
  readonly contact: number;
}

/** 발의 자리와 기울기: 디딘 발은 땅의 기울기에 붙고, 뜬 발은 땅을 따라 넘어간다 */
function footFrame(giant: Giant, foot: GiantFoot, heel = 0): FootFrame {
  const H = giant.height;
  const { stance, lift, toeOff, heelStrike } = GIANT_GAIT;
  const u = giant.walking ? footCycle(giant.phase, foot.side) : stance / 2;
  let { x, z, heading } = foot.from;
  let raised = 0;
  let pitch: number;
  if (u < stance) {
    const t = u / stance;
    // 뒤꿈치로 디뎌 바닥을 붙이고, 끝에 뒤꿈치부터 떨어진다
    pitch = toeOff * smooth(0.62, 1, t) ** 1.4 - heelStrike * (1 - smooth(0, 0.14, t));
  } else {
    const t = (u - stance) / (1 - stance);
    const go = smooth(0, 1, t);
    x = mix(x, foot.to.x, go);
    z = mix(z, foot.to.z, go);
    heading += wrapAngle(foot.to.heading - heading) * go;
    raised = lift * Math.sin(Math.PI * t) ** 1.3;
    pitch = mix(toeOff, -heelStrike, smooth(0, 0.85, t));
  }
  pitch += heel;
  const { fx, fz, sx, sz } = directions(heading);
  const e = 0.035 * H;
  const ground = meadowPoint(x, z);
  const along = normalize(sub(meadowPoint(x + fx * e, z + fz * e), meadowPoint(x - fx * e, z - fz * e)));
  const across = normalize(sub(meadowPoint(x + sx * e, z + sz * e), meadowPoint(x - sx * e, z - sz * e)));
  const normal = normalize(cross(along, across));
  // 발끝이나 뒤꿈치를 축으로 기운다
  const pivot = pitch > 0 ? 0.055 : -0.022;
  const up = add(scale(normal, Math.cos(pitch)), scale(along, Math.sin(pitch)));
  const forward = sub(scale(along, Math.cos(pitch)), scale(normal, Math.sin(pitch)));
  const sole = add(ground, scale(normal, raised * H));
  const ankle = add(add(sole, scale(along, pivot * H)), sub(scale(up, GIANT_JOINTS.ankle * H), scale(forward, pivot * H)));
  return { ankle, up, forward, pitch, ground, contact: 1 - smooth(0, lift, raised) };
}

const THIGH = GIANT_JOINTS.hip - GIANT_JOINTS.knee;
const SHIN = GIANT_JOINTS.knee - GIANT_JOINTS.ankle;

/** 옆 축 둘레 (아래로 뻗은 것이 +z로 간다), 앞 축 둘레 (아래로 뻗은 것이 +x로 간다). 정점 셰이더와 같은 방향이다 */
export const bendPitch = ([x, y, z]: Vec3, a: number): Vec3 => [x, y * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - y * Math.sin(a)];
export const bendRoll = ([x, y, z]: Vec3, a: number): Vec3 => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];

/** 몸집: 옆으로 굵은 정도 (그림과 같은 값) */
export const giantGirth = (seed: number): number => 0.9 + 0.26 * (seed * 7.31 - Math.floor(seed * 7.31));

/** 엉덩이에서 발목까지를 두 마디로 푼다 (몸 좌표, 키의 몫) */
function solveLeg(target: Vec3, frame: FootFrame, inverse: Quat, offset: number): Pick<GiantLeg, 'hip' | 'spread' | 'knee' | 'footPitch' | 'footRoll' | 'footYaw' | 'toe'> {
  const [tx, ty, tz] = target;
  const down = Math.sqrt(Math.max(1e-6, tx * tx + ty * ty - offset * offset));
  const spread = Math.atan2(tx, -ty) - Math.atan2(offset, down);
  const length = Math.min(Math.hypot(down, tz), (THIGH + SHIN) * 0.9995);
  const knee = Math.acos(clamp((length * length - THIGH * THIGH - SHIN * SHIN) / (2 * THIGH * SHIN), -1, 1));
  const hip = Math.atan2(tz, down) + Math.asin(clamp((SHIN * Math.sin(knee)) / length, -1, 1));
  // 정강이에서 본 발의 방향
  const local = (v: Vec3) => bendPitch(bendRoll(quatRotateVec3(inverse, v), -spread), knee - hip);
  const up = local(frame.up);
  const footPitch = Math.atan2(-up[2], up[1]);
  const footRoll = Math.asin(clamp(-up[0], -1, 1));
  const forward = bendRoll(bendPitch(local(frame.forward), -footPitch), -footRoll);
  return { hip, spread, knee, footPitch, footRoll, footYaw: Math.atan2(forward[0], forward[2]), toe: Math.max(0, frame.pitch) };
}

/** 거인의 자리와 자세. 두 발에서 골반을 정하고 다리를 거꾸로 푼다. */
export function giantPose(giant: Giant, time: number): GiantPose {
  const H = giant.height;
  const g = GIANT_GAIT;
  const seed = giant.wander[1] / (Math.PI * 2);
  const girth = giantGirth(seed);
  const cycle = giant.phase / (Math.PI * 2);
  const wave = (at: number) => Math.cos((cycle - at) * Math.PI * 2);
  const idle = giant.walking ? 0 : Math.sin(time * 0.21 + giant.wander[1]);
  // 오른발에 무게가 실린 정도 (-1 왼발 ~ 1 오른발): 디딘 발의 한가운데에서 가장 크다
  const weight = giant.walking ? wave(g.stance / 2) : idle * 0.8;
  const turn = giant.walking ? -g.hipTurn * wave(0) : 0;

  const { sx, sz } = directions(giant.heading);
  const shift = weight * g.shift * H;
  const under = meadowPoint(giant.x + sx * shift, giant.z + sz * shift);
  const up = normalize(sub(under, MEADOW_CENTER));
  const yaw = Math.PI / 2 - giant.heading + turn;
  const drop = weight * g.hipDrop;
  const rotation = quatMultiply(quatMultiply(quatFromUnitVectors([0, 1, 0], up), [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]), [0, 0, Math.sin(drop / 2), Math.cos(drop / 2)]);
  const inverse: Quat = [-rotation[0], -rotation[1], -rotation[2], rotation[3]];

  const frames = giant.feet.map((foot) => footFrame(giant, foot));
  const pivots = giant.feet.map(({ side }): Vec3 => [side * GIANT_JOINTS.hipSide * girth, GIANT_JOINTS.hip, 0]);
  // 두 다리가 다 닿는 가장 높은 골반. 부드럽게 작은 쪽을 고른다
  const [a, b] = frames.map(({ ankle }, i) => {
    const d = sub(add(under, scale(quatRotateVec3(rotation, pivots[i]), H)), ankle);
    const along = dot(d, up);
    const reach = (THIGH + SHIN) * g.extension * H;
    return Math.sqrt(Math.max(0, reach * reach - Math.max(0, dot(d, d) - along * along))) - along;
  });
  const blend = 0.03 * H;
  const h = Math.max(0, blend - Math.abs(a - b)) / blend;
  const height = Math.min(a, b) - (h * h * blend) / 4;
  // 디딘 직후 무게가 실려 무릎이 받는다
  const sink = giant.walking ? giant.feet.reduce((sum, { side }) => sum + smooth(0, 0.1, footCycle(giant.phase, side)) * (1 - smooth(0.1, 0.34, footCycle(giant.phase, side))), 0) : 0.3 + 0.1 * idle;
  const base = add(under, scale(up, height - sink * g.sink * H));

  const legs = giant.feet.map((foot, i): GiantLeg => {
    const { side } = foot;
    const offset = side * (GIANT_JOINTS.ankleSide - GIANT_JOINTS.hipSide) * girth;
    const solve = (frame: FootFrame) => solveLeg(sub(scale(quatRotateVec3(inverse, sub(frame.ankle, base)), 1 / H), pivots[i]), frame, inverse, offset);
    let frame = frames[i];
    let solved = solve(frame);
    // 비탈에서 뒤에 남은 다리: 발목이 더 굽지 못하는 만큼 뒤꿈치를 든다
    let heel = 0;
    for (let k = 0; k < 4 && giant.walking; k++) {
      heel = clamp(heel + (solved.footPitch - g.ankleLimit) * 0.8, 0, 0.9);
      frame = footFrame(giant, foot, heel);
      solved = solve(frame);
    }
    const arm = giant.walking ? -g.arm * Math.cos((footCycle(giant.phase, side) - 0.05) * Math.PI * 2) : 0.02 * idle;
    return { ...solved, arm, ankle: frame.ankle, ground: frame.ground, contact: frame.contact };
  });
  return {
    base,
    height: H,
    rotation,
    legs: [legs[0], legs[1]],
    lean: g.lean * (0.5 + seed) + 0.03 * sink + (giant.walking ? 0 : 0.02 * idle),
    tilt: -drop * 1.35,
    twist: giant.walking ? g.shoulderTurn * wave(0.03) : 0,
    seed,
  };
}

/** 원경의 거인 무리. `MeadowWorld`가 고정 단계마다 걷게 한다. */
export class Giants {
  readonly list = createGiants();

  step(dt: number, time: number, player: Vec3): void {
    for (const giant of this.list) stepGiant(giant, dt, time, player, this.list);
  }

  poses(time: number): GiantPose[] {
    return this.list.map((giant) => giantPose(giant, time));
  }
}
