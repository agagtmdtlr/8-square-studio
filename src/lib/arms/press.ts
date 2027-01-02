import { add, clamp, dot, length, lerp, normalize, quatRotateVec3, scale, sub, type Vec3 } from '../math/math';
import { Follow, shape } from './motion';
import { type ArmGoal, type ArmRest, type Finger, FINGERS, type HandShape, solveArm } from './pose';

/**
 * 검지로 누르기 (docs/lib/arms.md "누르기"): 손끝이 갈 곳에서 거꾸로 손목 자리를 구하고, 다가가기와 누르기를 차례로 잇는다.
 * 자리는 모두 눈 기준이다. GPU와 DOM에 의존하지 않는다.
 */

/** 검지만 편 손 */
export const POINT = shape({ thumb: [20, 26, 30, 0], index: [12, 12, 6, 0], middle: [62, 80, 50, 0], ring: [72, 88, 56, 0], pinky: [74, 86, 54, 0] });

/** 누를 것: 윗면 가운데, 바깥을 보는 단위 벡터, 눌리는 깊이 (미터) */
export interface PressTarget {
  readonly at: Vec3;
  readonly normal: Vec3;
  readonly travel: number;
}

/** 손끝 뼈의 끝에서 살갗까지의 두께 */
const PAD = 0.0015;
/** 누르기 전에 손끝이 멈추는 높이 */
const HOVER = 0.035;
/** 살짝 눌렀다 떼도 이만큼은 눌러 둔다 (초) */
const MIN_HOLD = 0.09;
/** 다가가기가 이만큼 되면 손끝이 버튼 위에 있다 */
const ARRIVED = 0.97;

/** 팔 길이의 이 몫까지만 펴고, 모자란 만큼 어깨를 내민다 (한도, 미터) */
const COMFORT = 0.93;
const MAX_LEAN = 0.37;

/** 손목이 `wrist`에 닿기에 팔이 모자라면 몸을 기울이듯 어깨를 내민다. `share`는 그 가운데 지금의 몫, `limit`은 한도 (미터) */
export function leanToward(rest: ArmRest, shoulder: Vec3, wrist: Vec3, share: number, limit = MAX_LEAN): Vec3 {
  const arm = length(sub(rest.elbow, rest.shoulder)) + length(sub(rest.wrist, rest.elbow));
  const way = sub(wrist, shoulder);
  return add(shoulder, scale(normalize(way), clamp(length(way) - arm * COMFORT, 0, limit) * share));
}

/** 자세를 풀었을 때 손가락 끝의 자리 */
export function fingertip(rest: ArmRest, goal: ArmGoal, finger: Finger): Vec3 {
  return tipOf(rest, goal, finger).tip;
}

function tipOf(rest: ArmRest, goal: ArmGoal, finger: Finger): { tip: Vec3; wrist: Vec3 } {
  const pose = solveArm(rest, goal);
  const last = pose.fingers[finger][2];
  const joints = rest.fingers[finger];
  return { tip: add(last.at, quatRotateVec3(last.turn, sub(joints[3], joints[2]))), wrist: pose.hand.at };
}

/** 한 손의 누르기: 누르는 동안 다가가서 누르고, 떼면 손끝부터 들고 돌아온다. 짧게 눌러도 끝까지 한 번 누른다 */
export class PressMotion {
  private readonly near = new Follow(0, 2.3, 0.95);
  private readonly push = new Follow(0, 4.5, 0.9);
  private wanted = false;
  private contact = 0;

  /** 누르러 가는 중이거나 누르고 있다 */
  get active(): boolean {
    return this.wanted;
  }

  /** 손이 누르는 자세로 넘어온 몫 (0~1) */
  get amount(): number {
    const t = clamp(this.near.value / ARRIVED, 0, 1);
    return t * t * (3 - 2 * t);
  }

  step(dt: number, held: boolean): void {
    if (held && !this.wanted) {
      this.wanted = true;
      this.contact = 0;
    }
    if (this.wanted && this.push.value > 0.93) this.contact += dt;
    if (this.wanted && !held && this.contact >= MIN_HOLD) this.wanted = false;
    this.near.step(this.wanted || this.push.value > 0.3 ? 1 : 0, dt);
    this.push.step(this.wanted && this.near.value > ARRIVED ? 1 : 0, dt);
  }

  /** 평소의 목표 `idle`을 누르는 자세 쪽으로 옮긴다. `forward`·`palm`은 누를 때 손이 향하는 쪽 */
  goal(rest: ArmRest, idle: ArmGoal, target: PressTarget, forward: Vec3, palm: Vec3): ArmGoal {
    const w = this.amount;
    if (w <= 0) return idle;
    const aimed: ArmGoal = { ...idle, forward, palm, shape: POINT };
    const { tip, wrist } = tipOf(rest, aimed, 'index');
    const lift = PAD + blend(HOVER, -target.travel, clamp(this.push.value, 0, 1));
    const over = add(sub(add(target.at, scale(target.normal, lift)), tip), wrist);
    // 옆에서 밀고 들어오지 않게 버튼 위쪽으로 둥글게 다가간다
    const arc = scale(target.normal, 0.03 * Math.sin(Math.PI * w));
    return {
      ...idle,
      shoulder: leanToward(rest, idle.shoulder, over, w),
      wrist: add(lerp(idle.wrist, over, w), arc),
      forward: normalize(lerp(idle.forward, forward, w)),
      palm: normalize(lerp(idle.palm, palm, w)),
      shape: mixShape(idle.shape, POINT, w),
    };
  }
}

/** 손끝이 버튼 머리를 밀어 넣은 깊이 (0 ~ `travel`). 머리 밖(`radius`)에 있으면 0 */
export function pressDepth(tip: Vec3, target: PressTarget, radius: number): number {
  const from = sub(tip, target.at);
  const height = dot(from, target.normal);
  if (length(sub(from, scale(target.normal, height))) > radius) return 0;
  return clamp(PAD - height, 0, target.travel);
}

const blend = (a: number, b: number, t: number): number => a + (b - a) * t;

export const mixShape = (a: HandShape, b: HandShape, t: number): HandShape =>
  Object.fromEntries(FINGERS.map((name) => [name, a[name].map((v, k) => blend(v, b[name][k], t))])) as unknown as HandShape;
