import { add, clamp, cross, dot, lerp, normalize, scale, sub, type Vec3 } from '../math/math';
import { Follow, OPEN, shape } from './motion';
import type { ArmGoal, ArmRest } from './pose';
import { leanToward, mixShape } from './press';

/**
 * 막대 쥐기 (docs/lib/arms.md "쥐기"): 손을 펴고 다가가 손바닥을 막대에 대고 손가락을 감는다. 막대가 움직이면 손이 따라간다.
 * 자리는 모두 눈 기준이다. GPU와 DOM에 의존하지 않는다.
 */

/** 반지름 1.6cm의 가로 막대를 감은 손. 네 손가락은 마디가 막대에 닿게 맞춘 값이고 엄지는 아래에서 감싼다 */
export const GRASP = shape({ thumb: [2, 14, 30, 0], index: [54, 46, 31, 4], middle: [54, 58, 39, 5], ring: [42, 55, 37, -5], pinky: [8, 46, 31, -4] });

/** 손목에서 막대 가운데까지: 손이 향하는 쪽, 손바닥이 보는 쪽, 새끼 쪽 (미터). 막대를 받치는 대가 중지와 약지 사이로 지난다 */
export const GRASP_AT = { ahead: 0.088, below: 0.03, outward: 0.01 } as const;

/** 먼 막대를 쥘 때 몸을 내미는 한도 (미터) */
const MAX_LEAN = 0.41;
/** 다가가기가 이만큼 되면 손바닥이 막대에 닿아 있다 */
const ARRIVED = 0.97;

/** 한 손의 쥐기: 다가가서 감고, 놓으면 손가락부터 펴고 돌아온다 */
export class GripMotion {
  private readonly near = new Follow(0, 2.2, 0.95);
  private readonly close = new Follow(0, 3.6, 0.95);

  /** 손이 막대로 넘어온 몫 (0~1) */
  get amount(): number {
    const t = clamp(this.near.value / ARRIVED, 0, 1);
    return t * t * (3 - 2 * t);
  }

  /** 막대를 쥐고 있어 움직일 수 있다 */
  get holding(): boolean {
    return this.near.value > ARRIVED && this.close.value > 0.8;
  }

  step(dt: number, held: boolean): void {
    this.near.step(held || this.close.value > 0.35 ? 1 : 0, dt);
    this.close.step(held && this.near.value > 0.9 ? 1 : 0, dt);
  }

  /** 평소의 목표 `idle`을 막대 가운데 `bar`를 쥐는 자세 쪽으로 옮긴다. `outward`는 손을 막대 가운데에서 엄지 쪽으로 비키는 거리 */
  goal(rest: ArmRest, idle: ArmGoal, bar: Vec3, forward: Vec3, palm: Vec3, outward: number = GRASP_AT.outward): ArmGoal {
    const w = this.amount;
    if (w <= 0) return idle;
    const down = normalize(sub(palm, scale(forward, dot(palm, forward))));
    const wide = cross(down, forward);
    const toPinky = dot(cross(rest.palm, sub(rest.fingers.middle[0], rest.wrist)), sub(rest.fingers.pinky[0], rest.fingers.index[0])) > 0 ? 1 : -1;
    const wrist = sub(bar, add(add(scale(forward, GRASP_AT.ahead), scale(down, GRASP_AT.below)), scale(wide, toPinky * outward)));
    // 막대를 옆에서 뚫고 들어오지 않게 손등 쪽으로 둥글게 내려앉는다
    const arc = scale(down, -0.05 * Math.sin(Math.PI * w));
    return {
      ...idle,
      shoulder: leanToward(rest, idle.shoulder, wrist, w, MAX_LEAN),
      wrist: add(lerp(idle.wrist, wrist, w), arc),
      forward: normalize(lerp(idle.forward, forward, w)),
      palm: normalize(lerp(idle.palm, palm, w)),
      shape: mixShape(mixShape(idle.shape, OPEN, w), GRASP, clamp(this.close.value, 0, 1)),
    };
  }
}
