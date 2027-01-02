import { Follow } from '../../lib/arms';
import { add, clamp, scale, type Vec3 } from '../../lib/math/math';
import { PANEL_AT, PANEL_NORMAL, PANEL_TILT } from './button';

/** 몸 쪽으로 당기는 레버의 자리와 움직임 (docs/content/twoHands.md "당기는 레버"). 미터, 월드. GPU와 DOM에 의존하지 않는다 */

/** 상판 가운데에서 옆으로, 축이 묻힌 깊이, 축에서 손잡이까지, 손잡이 굵기와 두 팔 사이의 반, 상판에 곧게 선 데서 쉴 때 뒤로·다 당겼을 때 앞으로 기운 각 */
export const PULL = { x: -0.27, sunk: 0.02, length: 0.128, gripRadius: 0.016, half: 0.063, back: 0.45, front: 0.9 } as const;

/** 엄지에서 새끼까지가 두 팔 사이에 들도록 손을 가운데에 둔다 (`GripMotion.goal`의 `outward`) */
export const PULL_OUTWARD = -0.0025;

/** `at`(0 쉼 ~ 1 다 당김)일 때 상판에 곧게 선 데서 앞으로 기운 각 */
export const pullLean = (at: number): number => -PULL.back + (PULL.back + PULL.front) * at;

/** `at`일 때 손잡이의 가운데 */
export function pullGrip(at: number): Vec3 {
  const angle = PANEL_TILT + pullLean(at);
  const pivot = add(add(PANEL_AT, [PULL.x, 0, 0]), scale(PANEL_NORMAL, -PULL.sunk));
  return add(pivot, [0, Math.cos(angle) * PULL.length, Math.sin(angle) * PULL.length]);
}

/** 쥐고 당기는 만큼 묵직하게 따라오고, 놓으면 용수철이 제자리로 돌려보낸다 */
export class PullState {
  private readonly follow = new Follow(0, 2.8, 0.95);
  private goal = 0;
  private held = false;

  /** 0 쉼 ~ 1 다 당김 */
  get at(): number {
    return clamp(this.follow.value, 0, 1);
  }

  /** `by`는 이번 걸음에 당긴 만큼 (밀면 -) */
  step(dt: number, held: boolean, by: number): void {
    if (held && !this.held) this.goal = this.at;
    this.held = held;
    this.goal = held ? clamp(this.goal + by, 0, 1) : 0;
    this.follow.step(this.goal, dt);
  }
}
