import { type ArmSide, Follow } from '../../lib/arms';
import { add, clamp, normalize, scale, type Vec3 } from '../../lib/math/math';
import { PANEL_AT, PANEL_NORMAL, PANEL_TILT } from './button';

/** 밀고 당기는 레버의 자리와 움직임 (docs/content/twoHands.md "레버"). 미터, 월드. GPU와 DOM에 의존하지 않는다 */

/** 상판 가운데에서 옆으로, 축이 상판 아래로 묻힌 깊이, 축에서 손잡이까지, 가운데에서 한쪽 끝까지의 각 */
export const LEVER = { x: 0.11, sunk: 0.03, length: 0.145, swing: 0.46, gripRadius: 0.016, gripLength: 0.112 } as const;

/** 레버가 `at`(-1 당김 ~ 1 밂)일 때 손잡이의 가운데 */
export function leverGrip(at: number): Vec3 {
  const angle = PANEL_TILT - at * LEVER.swing;
  const pivot = add(add(PANEL_AT, [LEVER.x, 0, 0]), scale(PANEL_NORMAL, -LEVER.sunk));
  return add(pivot, [0, Math.cos(angle) * LEVER.length, Math.sin(angle) * LEVER.length]);
}

/** 손잡이를 쥔 손이 향하는 쪽과 손바닥이 보는 쪽 (월드) */
export function gripHand(side: ArmSide): { forward: Vec3; palm: Vec3 } {
  const s = side === 'left' ? -1 : 1;
  return { forward: normalize([-s * 0.06, 0.12, -1]), palm: [0, -1, -0.12] };
}

/** 놓았을 때 가운데나 끝에서 이만큼 안이면 그 자리에 걸린다 */
const NOTCH = 0.18;

/** 쥔 손이 미는 만큼 묵직하게 따라오고, 놓으면 그 자리에 선다 */
export class LeverState {
  /** -1 끝까지 당김 ~ 1 끝까지 밂 */
  private readonly follow = new Follow(0, 3.6, 1);
  private goal = 0;

  get at(): number {
    return clamp(this.follow.value, -1, 1);
  }

  /** `push`는 이번 걸음에 민 만큼 (당기면 -) */
  step(dt: number, held: boolean, push: number): void {
    if (held) this.goal = clamp(this.goal + push, -1, 1);
    else {
      const notch = Math.round(this.goal);
      if (Math.abs(this.goal - notch) < NOTCH) this.goal = notch;
    }
    this.follow.step(this.goal, dt);
  }
}
