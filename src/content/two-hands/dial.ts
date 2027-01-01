import { PINCH_KNOB } from '../../lib/arms';
import { add, clamp, scale, type Vec3 } from '../../lib/math/math';
import { PANEL_AT, PANEL_NORMAL } from './button';

/** 돌리는 다이얼의 자리와 움직임 (docs/content/twoHands.md "다이얼"). 미터, 월드. GPU와 DOM에 의존하지 않는다 */

/** 상판 가운데에서 옆으로, 꼭지의 크기(집는 손에 맞춘 값), 가운데에서 한쪽 끝까지의 각, 눈금 수 */
export const DIAL = { x: 0.27, ...PINCH_KNOB, range: (135 * Math.PI) / 180, marks: 11 } as const;

/** 꼭지 밑면의 가운데 */
export const DIAL_AT: Vec3 = add(PANEL_AT, [DIAL.x, 0, 0]);
/** 손을 고를 때 보는 자리: 꼭지의 한가운데 */
export const DIAL_MIDDLE: Vec3 = add(DIAL_AT, scale(PANEL_NORMAL, DIAL.height / 2));

/** 눈금 하나의 각과, 가운데에서 한쪽 끝까지의 눈금 수 */
export const DIAL_STEP = (DIAL.range * 2) / (DIAL.marks - 1);
const END = (DIAL.marks - 1) / 2;

/** 휠 한 칸에 눈금 하나씩, 손이 돌리는 만큼 돌고, 놓으면 그 자리에 선다 */
export class DialState {
  /** 지금 각 (라디안, +가 시계 방향) */
  angle = 0;
  /** 돌려서 갈 눈금 (가운데가 0) */
  private goal = 0;
  /** 이번에 잡고 나서 휠을 굴렸다 */
  private moving = false;

  /** 0 왼쪽 끝 ~ 1 오른쪽 끝 */
  get share(): number {
    return (this.angle / DIAL.range + 1) / 2;
  }

  /** `notches`는 이번 걸음에 굴린 휠의 칸 수(정수), `carry`는 그만큼 돌리려 할 때 손이 실제로 돌린 각을 낸다 */
  step(dt: number, held: boolean, notches: number, carry: (by: number) => number): void {
    if (!held) {
      this.goal = Math.round(this.angle / DIAL_STEP);
      this.moving = false;
      return;
    }
    // 돌리다 놓아 눈금 사이에 서 있으면 다음에 굴릴 때 눈금에 맞는다
    if (notches) {
      this.goal = clamp(this.goal + notches, -END, END);
      this.moving = true;
    }
    if (!this.moving) return;
    const by = (this.goal * DIAL_STEP - this.angle) * (1 - Math.exp(-dt * 16));
    if (Math.abs(by) > 1e-5) this.angle = clamp(this.angle + carry(by), -DIAL.range, DIAL.range);
  }
}
