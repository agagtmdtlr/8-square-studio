import type { ArmSide, PressTarget } from '../../lib/arms';
import { add, cross, normalize, scale, type Vec3 } from '../../lib/math/math';

/** 빨간 버튼의 자리와 손이 누르는 법 (docs/content/twoHands.md "버튼"). 미터, 월드. GPU와 DOM에 의존하지 않는다 */

/** 상판 가운데 */
export const PANEL_AT: Vec3 = [0, 1.37, -0.53];
/** 상판이 보는 사람 쪽으로 기운 각 */
export const PANEL_TILT = 0.5;
export const PANEL_NORMAL: Vec3 = [0, Math.cos(PANEL_TILT), Math.sin(PANEL_TILT)];

/** 머리의 반지름, 눌리지 않았을 때 상판 위로 나온 높이, 눌리는 깊이 */
export const CAP = { radius: 0.036, height: 0.026, travel: 0.011 } as const;

/** 손끝이 닿는 머리 꼭대기 */
export const BUTTON: PressTarget = { at: add(PANEL_AT, scale(PANEL_NORMAL, CAP.height)), normal: PANEL_NORMAL, travel: CAP.travel };

/** 버튼이 시선에서 옆으로, 위아래로 이 각 안에 있으면 (화면에 보이면) 손이 누르러 간다 */
const SIGHT = { across: Math.tan((44 * Math.PI) / 180), up: Math.tan((27 * Math.PI) / 180) };

/** `at`은 눈 기준의 버튼 자리 (-Z가 앞) */
export function inSight([x, y, z]: Vec3): boolean {
  return z < 0 && Math.abs(x) < -z * SIGHT.across && Math.abs(y) < -z * SIGHT.up;
}

/** 누르는 손이 향하는 쪽과 손바닥이 보는 쪽 (월드): 제 어깨 쪽에서 비스듬히 내려온다 */
export function pressHand(side: ArmSide): { forward: Vec3; palm: Vec3 } {
  const s = side === 'left' ? -1 : 1;
  const forward = normalize([-s * 0.3, -0.12, -0.95]);
  const across = normalize(cross(forward, [0, 1, 0]));
  return { forward, palm: normalize(cross(forward, across)) };
}

/** 이만큼 눌리면 딸깍하고, 이만큼 올라와야 다시 누를 수 있다 (눌리는 깊이의 몫) */
const CLICK = 0.7;
const RELEASE = 0.35;

/** 누를 때마다 불이 켜졌다 꺼진다 */
export class ButtonState {
  lit = false;
  /** 머리가 들어간 깊이 (미터) */
  depth = 0;
  /** 불의 밝기 (0~1). 켜질 때 빠르고 꺼질 때 조금 남는다 */
  glow = 0;
  private down = false;

  step(dt: number, pushed: number): void {
    // 손끝보다 높이 올라오지 않고, 손끝이 떠나면 용수철이 밀어 올린다
    this.depth = Math.max(pushed, this.depth - dt * 0.16);
    const share = this.depth / CAP.travel;
    if (!this.down && share > CLICK) {
      this.down = true;
      this.lit = !this.lit;
    } else if (this.down && share < RELEASE) this.down = false;
    const goal = this.lit ? 1 : 0;
    this.glow += (goal - this.glow) * (1 - Math.exp(-dt * (this.lit ? 30 : 9)));
  }
}

