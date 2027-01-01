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

const STEP = (DIAL.range * 2) / (DIAL.marks - 1);
/** 눈금에 걸리는 세기 (0이면 매끈하고 1이면 눈금에 붙는다) */
const DETENT = 0.75;

/** 손이 돌리는 만큼 돌고, 눈금마다 살짝 걸리며, 놓으면 그 자리에 선다 */
export class DialState {
  /** 지금 각 (라디안, +가 시계 방향) */
  angle = 0;
  /** 마우스가 바란 각. 눈금에 걸리기 전의 값 */
  private wanted = 0;

  /** 0 왼쪽 끝 ~ 1 오른쪽 끝 */
  get share(): number {
    return (this.angle / DIAL.range + 1) / 2;
  }

  /** `push`는 이번 걸음에 돌리려 한 각, `carry`는 그만큼 돌리려 할 때 손이 실제로 돌린 각을 낸다 */
  step(dt: number, held: boolean, push: number, carry: (by: number) => number): void {
    if (!held) {
      this.wanted = this.angle;
      return;
    }
    this.wanted = clamp(this.wanted + push, -DIAL.range, DIAL.range);
    const phase = ((this.wanted + DIAL.range) / STEP) * 2 * Math.PI;
    const goal = this.wanted - (Math.sin(phase) * DETENT * STEP) / (2 * Math.PI);
    const by = (goal - this.angle) * (1 - Math.exp(-dt * 16));
    if (Math.abs(by) > 1e-5) this.angle = clamp(this.angle + carry(by), -DIAL.range, DIAL.range);
  }
}
