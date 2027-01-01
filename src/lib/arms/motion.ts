import { clamp, normalize, type Vec3 } from '../math/math';
import type { ArmGoal, Finger, FingerBend, HandShape } from './pose';

/**
 * 1인칭 두 팔의 기본 움직임 (docs/lib/arms.md): 숨쉬기, 시점을 돌릴 때 늦게 따라오기, 뻗으며 쥐기.
 * 자리는 모두 눈 기준이다 (+X 오른쪽, +Y 위, -Z 앞, 미터). GPU와 DOM에 의존하지 않는다.
 */

export type ArmSide = 'left' | 'right';
export const ARM_SIDES: readonly ArmSide[] = ['left', 'right'];

/** 보이는 값 (콘텐츠의 튜닝이 준다) */
export interface ArmsLook {
  /** 쉬는 손목의 자리: 옆, 아래, 앞 */
  readonly side: number;
  readonly drop: number;
  readonly ahead: number;
  /** 뻗을 때 앞으로 더 나가는 거리 */
  readonly reach: number;
  /** 숨쉬기의 크기 (미터) */
  readonly breath: number;
  /** 시점을 돌릴 때 늦게 따라오는 정도 */
  readonly lag: number;
}
export const ARMS_LOOK: ArmsLook = { side: 0.135, drop: 0.15, ahead: 0.34, reach: 0.16, breath: 0.004, lag: 1 };

const deg = Math.PI / 180;
export const shape = (values: Record<Finger, FingerBend>): HandShape =>
  Object.fromEntries(Object.entries(values).map(([name, bend]) => [name, bend.map((v) => v * deg)])) as unknown as HandShape;

/** 힘을 뺀 손: 새끼 쪽으로 갈수록 더 굽는다 */
export const RELAXED = shape({ thumb: [-4, 4, 6, 0], index: [-10, 10, 6, -3], middle: [-5, 15, 9, -1], ring: [0, 18, 11, 1], pinky: [3, 18, 11, 3] });
/** 앞으로 내밀며 편 손 */
export const OPEN = shape({ thumb: [-8, 2, 2, 0], index: [3, 8, 5, 7], middle: [4, 8, 5, 1], ring: [6, 10, 6, -5], pinky: [8, 12, 8, -11] });
/** 쥔 손. 끝 마디는 가운데 마디의 2/3쯤 따라 굽는다 (Rijpkema & Girard 1991) */
export const FIST = shape({ thumb: [30, 34, 40, 0], index: [74, 92, 60, 0], middle: [80, 96, 62, 0], ring: [83, 96, 62, 0], pinky: [84, 92, 60, 0] });

/** 목표를 따라가는 감쇠 스프링 (반 암시적 오일러, 큰 걸음은 나눠 간다) */
export class Follow {
  velocity = 0;
  constructor(
    public value: number,
    private readonly frequency: number,
    private readonly damping: number,
  ) {}

  step(goal: number, dt: number): number {
    const w = 2 * Math.PI * this.frequency;
    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.velocity += (w * w * (goal - this.value) - 2 * this.damping * w * this.velocity) * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
}

/** 손가락마다 쥐기가 늦게 시작하는 시간 (초): 새끼부터 차례로 감긴다 */
const GRIP_DELAY: Readonly<Record<Finger, number>> = { pinky: 0, ring: 0.025, middle: 0.05, index: 0.08, thumb: 0.13 };
/** 뻗기 시작하고 이만큼 지나 쥔다 (먼저 손을 편다) */
const GRIP_AFTER = 0.2;
/** 시점을 이보다 빨리 돌려도 팔은 이만큼만 뒤처진다 (라디안) */
const MAX_LAG = 0.16;

class ArmState {
  readonly reach = new Follow(0, 2.1, 0.82);
  readonly grip: Readonly<Record<Finger, Follow>> = {
    thumb: new Follow(0, 3.2, 0.95), index: new Follow(0, 3.4, 0.95), middle: new Follow(0, 3.4, 0.95), ring: new Follow(0, 3.4, 0.95), pinky: new Follow(0, 3.4, 0.95),
  };
  held = 0;
}

export class ArmsMotion {
  private readonly arms: Readonly<Record<ArmSide, ArmState>> = { left: new ArmState(), right: new ArmState() };
  private readonly lagX = new Follow(0, 1.9, 0.62);
  private readonly lagY = new Follow(0, 2.1, 0.66);
  private time = 0;

  /** `turnX`·`turnY`는 이번 걸음에 시점이 돈 각 (라디안, +가 오른쪽·위) */
  step(dt: number, turnX: number, turnY: number, pressed: Readonly<Record<ArmSide, boolean>>): void {
    if (dt <= 0) return;
    this.time += dt;
    const lag = (turn: number) => clamp((-turn / dt) * 0.05, -MAX_LAG, MAX_LAG);
    this.lagX.step(lag(turnX), dt);
    this.lagY.step(lag(turnY), dt);
    for (const side of ARM_SIDES) {
      const arm = this.arms[side];
      arm.held = pressed[side] ? arm.held + dt : 0;
      arm.reach.step(pressed[side] ? 1 : 0, dt);
      for (const [finger, grip] of Object.entries(arm.grip) as [Finger, Follow][]) grip.step(arm.held > GRIP_AFTER + GRIP_DELAY[finger] ? 1 : 0, dt);
    }
  }

  /** 지금 팔의 목표 (눈 기준) */
  goal(side: ArmSide, look: ArmsLook = ARMS_LOOK): ArmGoal {
    const arm = this.arms[side];
    const s = side === 'left' ? -1 : 1;
    const reach = clamp(arm.reach.value, -0.1, 1.15);
    // 두 팔이 기계처럼 똑같이 움직이지 않게 왼팔의 박자를 조금 늦춘다
    const t = this.time - (side === 'left' ? 0.35 : 0);
    const breath = Math.sin(t * 2 * Math.PI * 0.24) * look.breath;
    const drift = (Math.sin(t * 0.71 + s) + Math.sin(t * 1.13 + 2 * s) * 0.6) * look.breath * 0.5;
    const yaw = this.lagX.value * look.lag;
    const pitch = this.lagY.value * look.lag;
    const ahead = look.ahead + look.reach * reach;
    const wrist: Vec3 = [
      s * look.side * (1 - 0.3 * reach) + drift + yaw * ahead,
      -look.drop + 0.07 * reach + breath + pitch * ahead,
      -ahead,
    ];
    const roll = s * (0.42 - 0.22 * reach) + yaw * 0.9;
    const forward = normalize([s * (0.1 - 0.12 * reach) + yaw * 0.6, 0.55 - 0.25 * reach + pitch * 0.6, -1]);
    return {
      shoulder: [s * 0.19 + yaw * 0.1, -0.24 + breath * 0.7, 0.06],
      wrist,
      forward,
      // 손등이 위와 바깥을 보고 손바닥은 아래 안쪽을 본다
      palm: normalize([-s * (0.2 + Math.abs(roll) * 0.3), -0.85, -0.5]),
      pole: normalize([s * 0.25, -1, 0.1]),
      shape: this.shape(arm, reach, t),
    };
  }

  private shape(arm: ArmState, reach: number, t: number): HandShape {
    const open = clamp(reach * 1.4, 0, 1);
    return Object.fromEntries(
      (Object.keys(arm.grip) as Finger[]).map((finger, i) => {
        const grip = clamp(arm.grip[finger].value, 0, 1.04);
        const idle = Math.sin(t * 0.9 + i * 0.8) * 1.4 * deg * (1 - grip);
        const bend = RELAXED[finger].map((relaxed, k) => {
          const loose = relaxed + (OPEN[finger][k] - relaxed) * open;
          return loose + (FIST[finger][k] - loose) * grip + (k < 2 ? idle : 0);
        });
        return [finger, bend];
      }),
    ) as unknown as HandShape;
  }
}
