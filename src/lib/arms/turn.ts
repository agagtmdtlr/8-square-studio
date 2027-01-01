import { add, clamp, cross, dot, lerp, normalize, quatFromAxisAngle, quatRotateVec3, scale, sub, type Vec3 } from '../math/math';
import { Follow, shape } from './motion';
import type { ArmGoal, ArmRest } from './pose';
import { leanToward, mixShape } from './press';

/**
 * 다이얼 돌리기 (docs/lib/arms.md "돌리기"): 엄지·검지·중지로 꼭지의 옆을 집고 축을 따라 손째 돈다.
 * 손목이 더 돌지 못하는 데까지 가면 손가락을 벌려 되돌아와 다시 집는다. 자리는 모두 눈 기준이다. GPU와 DOM에 의존하지 않는다.
 */

/** `PINCH`가 맞는 꼭지의 크기 (미터) */
export const PINCH_KNOB = { radius: 0.025, height: 0.034 } as const;

/** 꼭지를 집은 손. 엄지·검지·중지의 살갗이 꼭지 옆면에 닿게 실제 팔 모델의 꼭짓점으로 맞춘 값이다 */
export const PINCH = shape({ thumb: [-17, 14, 42, 0], index: [3, 52, 38, -9], middle: [54, 33, 19, -9], ring: [30, 63, 39, 0], pinky: [34, 63, 39, 0] });
/** 집기 전에 벌린 손 */
export const UNPINCH = shape({ thumb: [-30, 8, 32, 0], index: [-10, 44, 32, -3], middle: [38, 27, 16, -4], ring: [24, 54, 34, 0], pinky: [28, 54, 34, 0] });

/** 손목에서 꼭지 밑면 가운데까지: 손이 향하는 쪽, 손바닥이 보는 쪽, 엄지 쪽 (미터) */
const KNOB_AT: Vec3 = [0.0992, 0.0731, 0.0383];
/** 꼭지의 축(박힌 쪽)을 같은 세 방향으로 나타낸 것 */
const AXIS = normalize([0.3701, 0.929, 0.2296]);

/** 손이 가운데에서 한쪽으로 돌 수 있는 각 (라디안) */
export const TURN_REACH = 0.62;
/** 꼭지를 위에서 집으면 손목이 꼭지보다 멀어 누르기보다 몸을 더 내민다 (한도, 미터) */
const MAX_LEAN = 0.38;
const ARRIVED = 0.97;
/** 쥐고 있다고 보는 몫과, 다시 집으려고 벌린 몫 */
const CLOSED = 0.85;
const OPENED = 0.3;

export class TurnMotion {
  private readonly near = new Follow(0, 2.2, 0.95);
  private readonly close = new Follow(0, 4.2, 0.95);
  private readonly swing = new Follow(0, 3.2, 1);
  /** 다시 집으러 되돌아갈 각. 아니면 null */
  private back: number | null = null;

  /** 손이 다이얼로 넘어온 몫 (0~1) */
  get amount(): number {
    const t = clamp(this.near.value / ARRIVED, 0, 1);
    return t * t * (3 - 2 * t);
  }

  /** 꼭지를 집고 있어 돌릴 수 있다 */
  get holding(): boolean {
    return this.back === null && this.near.value > ARRIVED && this.close.value > CLOSED;
  }

  /** 손이 가운데에서 돈 각 (+가 시계 방향) */
  get twist(): number {
    return this.swing.value;
  }

  /** 꼭지를 `by`만큼 돌리려 할 때 지금 손으로 돌릴 수 있는 만큼. 손도 함께 돌고, 모자라면 다시 집으러 간다 */
  carry(by: number): number {
    if (!this.holding) return 0;
    const moved = clamp(by, -TURN_REACH - this.twist, TURN_REACH - this.twist);
    this.swing.value += moved;
    this.swing.velocity = 0;
    if (Math.abs(by - moved) > 1e-4) this.back = -Math.sign(by) * TURN_REACH * 0.85;
    return moved;
  }

  step(dt: number, held: boolean): void {
    if (!held) this.back = null;
    this.near.step(held || this.close.value > 0.35 ? 1 : 0, dt);
    this.close.step(held && this.back === null && this.near.value > 0.9 ? 1 : 0, dt);
    // 꼭지에서 손가락을 뗀 동안에만 손을 되돌린다
    if (this.close.value > OPENED) return;
    if (this.back !== null) {
      this.swing.step(this.back, dt);
      if (Math.abs(this.swing.value - this.back) < 0.03) this.back = null;
    } else if (!held) this.swing.step(0, dt);
  }

  /** 평소의 목표 `idle`을 꼭지를 집는 자세 쪽으로 옮긴다. `knob`은 꼭지 밑면 가운데, `normal`은 꼭지가 솟은 쪽 */
  goal(rest: ArmRest, idle: ArmGoal, knob: Vec3, normal: Vec3): ArmGoal {
    const w = this.amount;
    if (w <= 0) return idle;
    const close = clamp(this.close.value, 0, 1);
    // 손목이 꺾이지 않게 어깨에서 꼭지로 가는 쪽을 향하고, 팔꿈치를 바깥으로 든다
    const heading = sub(knob, idle.shoulder);
    const [px, py, pz] = idle.pole;
    const { forward, palm, thumb } = pinchFrame(rest, normal, quatRotateVec3(quatFromAxisAngle(normal, -this.twist), heading));
    const reach = add(add(scale(forward, KNOB_AT[0]), scale(palm, KNOB_AT[1])), scale(thumb, KNOB_AT[2]));
    const wrist = add(sub(knob, reach), scale(normal, 0.008 * (1 - close)));
    // 꼭지를 옆에서 치지 않게 위에서 내려앉는다
    const arc = scale(normal, 0.05 * Math.sin(Math.PI * w));
    return {
      ...idle,
      shoulder: leanToward(rest, idle.shoulder, wrist, w, MAX_LEAN),
      wrist: add(lerp(idle.wrist, wrist, w), arc),
      forward: normalize(lerp(idle.forward, forward, w)),
      palm: normalize(lerp(idle.palm, palm, w)),
      pole: normalize([px * (1 + 5 * w), py, pz]),
      shape: mixShape(mixShape(idle.shape, UNPINCH, w), PINCH, close),
    };
  }
}

/** 꼭지의 축과 손이 향할 쪽에서 손의 세 방향을 구한다. 손마다 엄지가 반대쪽이라 도는 방향을 뒤집는다 */
function pinchFrame(rest: ArmRest, normal: Vec3, heading: Vec3): { forward: Vec3; palm: Vec3; thumb: Vec3 } {
  const { wrist, fingers, palm } = rest;
  const hand = dot(cross(sub(fingers.middle[0], wrist), palm), sub(fingers.index[0], fingers.pinky[0])) > 0 ? 1 : -1;
  const axis = scale(normal, -1);
  const ahead = normalize(sub(heading, scale(axis, dot(heading, axis))));
  const side = scale(cross(axis, ahead), hand);
  // 손 좌표에서 축에 수직인 두 방향: 손이 향하는 쪽을 꼭지 면에 눕힌 것과 그 옆
  const flat = Math.hypot(AXIS[1], AXIS[2]);
  const e1: Vec3 = [flat, (-AXIS[0] * AXIS[1]) / flat, (-AXIS[0] * AXIS[2]) / flat];
  const e2 = cross(AXIS, e1);
  const world = (k: 0 | 1 | 2): Vec3 => add(add(scale(axis, AXIS[k]), scale(ahead, e1[k])), scale(side, e2[k]));
  return { forward: world(0), palm: world(1), thumb: world(2) };
}
