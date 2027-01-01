import { describe, expect, it } from 'vitest';
import { add, cross, dot, length, normalize, quatRotateVec3, sub, type Vec3 } from '../math/math';
import { GRASP, GRASP_AT, GripMotion, ARM_SIDES, type ArmRest, ArmsMotion, type ArmSide, FINGERS, fingertip, type FingerRest, FIST, PINCH, pressDepth, PressMotion, type PressTarget, RELAXED, solveArm, solveTwoBone, TURN_REACH, TurnMotion, twistedFore } from './index';

/** 시험용 팔: 옆으로 뻗고 손바닥이 아래를 본다 */
function restArm(side: ArmSide): ArmRest {
  const s = side === 'left' ? -1 : 1;
  const finger = (z: number, x = 0.64): FingerRest => [[s * x, 0, z], [s * (x + 0.04), 0, z], [s * (x + 0.065), 0, z], [s * (x + 0.085), 0, z]];
  return {
    shoulder: [0, 0, 0], elbow: [s * 0.29, 0, 0], wrist: [s * 0.55, 0, 0], palm: [0, -1, 0], hinge: [0, s, 0],
    fingers: {
      thumb: [[s * 0.57, -0.01, -0.03], [s * 0.6, -0.015, -0.055], [s * 0.63, -0.015, -0.07], [s * 0.655, -0.015, -0.08]],
      index: finger(-0.03), middle: finger(-0.01), ring: finger(0.01), pinky: finger(0.03, 0.63),
    },
  };
}
const near = (a: Vec3, b: Vec3, digits = 5) => a.forEach((v, k) => expect(v).toBeCloseTo(b[k], digits));
const none = { left: false, right: false };
const run = (motion: ArmsMotion, seconds: number, pressed = none, turn = 0) => {
  for (let t = 0; t < seconds; t += 1 / 120) motion.step(1 / 120, turn, 0, pressed);
};

describe('두 마디 IK', () => {
  it('닿는 곳이면 손목이 그 자리에 가고 마디 길이가 그대로다', () => {
    const goal: Vec3 = [0.1, -0.1, -0.4];
    const { elbow, wrist } = solveTwoBone([0, 0, 0], goal, [0, -1, 0], 0.29, 0.26);
    near(wrist, goal);
    expect(length(elbow)).toBeCloseTo(0.29);
    expect(length(sub(wrist, elbow))).toBeCloseTo(0.26);
    expect(elbow[1]).toBeLessThan(wrist[1] / 2);
  });
  it('너무 멀거나 팔꿈치 쪽이 팔과 나란해도 값이 깨지지 않는다', () => {
    for (const goal of [[0, 0, -9], [0, 0, 0], [0, -0.4, 0]] as Vec3[]) {
      const { elbow, wrist } = solveTwoBone([0, 0, 0], goal, [0, -1, 0], 0.29, 0.26);
      expect([...elbow, ...wrist].every(Number.isFinite)).toBe(true);
    }
  });
});

describe('팔 자세', () => {
  it.each(ARM_SIDES)('%s: 팔, 손목, 손이 목표를 따르고 관절이 이어진다', (side) => {
    const rest = restArm(side);
    const goal = new ArmsMotion().goal(side);
    const pose = solveArm(rest, goal);
    near(add(pose.upper.at, quatRotateVec3(pose.upper.turn, sub(rest.elbow, rest.shoulder))), pose.fore.at);
    near(add(pose.fore.at, quatRotateVec3(pose.fore.turn, sub(rest.wrist, rest.elbow))), pose.hand.at);
    near(pose.hand.at, goal.wrist);
    near(quatRotateVec3(pose.hand.turn, normalize(sub(rest.fingers.middle[0], rest.wrist))), goal.forward);
    expect(dot(quatRotateVec3(pose.hand.turn, rest.palm), goal.palm)).toBeGreaterThan(0.9);
    // 비틀림을 모두 준 아래팔은 팔 축을 그대로 둔다
    near(quatRotateVec3(twistedFore(pose, 1), normalize(sub(rest.wrist, rest.elbow))), pose.foreAxis);
  });
  it.each(ARM_SIDES)('%s: 쥐면 손가락 끝이 손바닥 쪽으로 온다', (side) => {
    const rest = restArm(side);
    const goal = new ArmsMotion().goal(side);
    const tip = (shape: typeof FIST, name: (typeof FINGERS)[number]) => {
      const pose = solveArm(rest, { ...goal, shape });
      const last = pose.fingers[name][2];
      const end = add(last.at, quatRotateVec3(last.turn, sub(rest.fingers[name][3], rest.fingers[name][2])));
      return { palm: dot(sub(end, pose.hand.at), quatRotateVec3(pose.hand.turn, rest.palm)), far: length(sub(end, pose.hand.at)) };
    };
    for (const name of ['index', 'middle', 'ring', 'pinky'] as const) {
      expect(tip(FIST, name).palm).toBeGreaterThan(0.01);
      expect(tip(FIST, name).far).toBeLessThan(tip(RELAXED, name).far);
    }
    expect(tip(FIST, 'thumb').palm).toBeGreaterThan(tip(RELAXED, 'thumb').palm);
  });
  it('두 팔은 좌우가 거울처럼 맞는다', () => {
    const poses = ARM_SIDES.map((side) => solveArm(restArm(side), { ...new ArmsMotion().goal(side, { side: 0.17, drop: 0.2, ahead: 0.42, reach: 0.16, breath: 0, lag: 1 }), shape: FIST }));
    for (const name of FINGERS) near([-poses[0].fingers[name][2].at[0], poses[0].fingers[name][2].at[1], poses[0].fingers[name][2].at[2]], poses[1].fingers[name][2].at);
  });
});

describe('기본 움직임', () => {
  it('누른 팔만 앞으로 뻗고, 편 다음 쥐고, 놓으면 돌아온다', () => {
    const motion = new ArmsMotion();
    const start = motion.goal('right');
    run(motion, 0.18, { left: false, right: true });
    expect(motion.goal('right').shape.middle[1]).toBeLessThan(RELAXED.middle[1]);
    run(motion, 1.5, { left: false, right: true });
    expect(motion.goal('right').wrist[2]).toBeLessThan(start.wrist[2] - 0.12);
    expect(motion.goal('right').shape.middle[1]).toBeCloseTo(FIST.middle[1], 1);
    expect(motion.goal('left').wrist[2]).toBeCloseTo(start.wrist[2], 2);
    run(motion, 2);
    expect(motion.goal('right').wrist[2]).toBeCloseTo(start.wrist[2], 2);
  });
  it('시점을 오른쪽으로 돌리면 팔이 왼쪽으로 뒤처졌다가 멈추면 돌아온다', () => {
    const motion = new ArmsMotion();
    const still = new ArmsMotion();
    run(motion, 0.5, none, 0.02);
    run(still, 0.5);
    expect(motion.goal('left').wrist[0]).toBeLessThan(still.goal('left').wrist[0] - 0.01);
    run(motion, 3);
    run(still, 3);
    near(motion.goal('left').wrist, still.goal('left').wrist, 3);
  });
  it('프레임이 길게 끊겨도 튀지 않는다', () => {
    const motion = new ArmsMotion();
    motion.step(0.5, 3, -3, { left: true, right: true });
    expect(motion.goal('left').wrist.every((v) => Math.abs(v) < 1)).toBe(true);
  });
});

describe('검지로 누르기', () => {
  const target: PressTarget = { at: [0, -0.2, -0.5], normal: normalize([0, 0.88, 0.48]), travel: 0.011 };
  const goalOf = (press: PressMotion, side: ArmSide) => press.goal(restArm(side), new ArmsMotion().goal(side), target, normalize([side === 'left' ? 0.3 : -0.3, -0.12, -0.95]), [0, -1, 0]);
  const depth = (press: PressMotion, side: ArmSide) => pressDepth(fingertip(restArm(side), goalOf(press, side), 'index'), target, 0.036);
  const hold = (press: PressMotion, seconds: number, held: boolean, each = () => {}) => {
    for (let t = 0; t < seconds; t += 1 / 120) {
      press.step(1 / 120, held);
      each();
    }
  };

  it.each(ARM_SIDES)('%s: 누르고 있으면 손끝이 버튼을 끝까지 밀고, 떼면 쉬는 자세로 돌아온다', (side) => {
    const press = new PressMotion();
    hold(press, 1.5, true);
    expect(depth(press, side)).toBeCloseTo(target.travel, 3);
    hold(press, 2, false);
    expect(depth(press, side)).toBe(0);
    near(goalOf(press, side).wrist, new ArmsMotion().goal(side).wrist, 3);
  });
  it('짧게 눌렀다 떼도 한 번 끝까지 누른다', () => {
    const press = new PressMotion();
    hold(press, 0.05, true);
    let deepest = 0;
    hold(press, 2, false, () => (deepest = Math.max(deepest, depth(press, 'right'))));
    expect(deepest).toBeGreaterThan(target.travel * 0.9);
    expect(press.active).toBe(false);
  });
  it('머리 밖을 짚으면 눌리지 않는다', () => {
    expect(pressDepth([0.05, -0.25, -0.5], target, 0.036)).toBe(0);
  });
});

describe('막대 쥐기', () => {
  const forward: Vec3 = [0, 0, -1];
  const palm: Vec3 = [0, -1, 0];
  const goalOf = (grip: GripMotion, side: ArmSide, bar: Vec3) => grip.goal(restArm(side), new ArmsMotion().goal(side), bar, forward, palm);
  const run = (grip: GripMotion, seconds: number, held: boolean) => {
    for (let t = 0; t < seconds; t += 1 / 120) grip.step(1 / 120, held);
  };

  it.each(ARM_SIDES)('%s: 쥔 손은 막대를 따라가고 막대가 중지와 약지 사이에 온다', (side) => {
    const grip = new GripMotion();
    run(grip, 1.5, true);
    expect(grip.holding).toBe(true);
    const s = side === 'left' ? -1 : 1;
    for (const bar of [[0, -0.2, -0.45], [0, -0.16, -0.5]] as Vec3[]) {
      const { wrist, shape } = goalOf(grip, side, bar);
      near(wrist, [bar[0] - s * GRASP_AT.outward, bar[1] + GRASP_AT.below, bar[2] + GRASP_AT.ahead], 3);
      expect(shape.middle[1]).toBeCloseTo(GRASP.middle[1], 2);
    }
  });
  it('놓으면 쉬는 자세로 돌아온다', () => {
    const grip = new GripMotion();
    run(grip, 1.5, true);
    run(grip, 2.5, false);
    expect(grip.holding).toBe(false);
    near(goalOf(grip, 'right', [0, -0.2, -0.45]).wrist, new ArmsMotion().goal('right').wrist, 3);
  });
});

describe('다이얼 돌리기', () => {
  const knob: Vec3 = [0, -0.25, -0.5];
  const normal: Vec3 = [0, 1, 0];
  const goalOf = (turn: TurnMotion, side: ArmSide) => turn.goal(restArm(side), new ArmsMotion().goal(side), knob, normal);
  const run = (turn: TurnMotion, seconds: number, held: boolean) => {
    for (let t = 0; t < seconds; t += 1 / 120) turn.step(1 / 120, held);
  };

  it.each(ARM_SIDES)('%s: 손이 꼭지 둘레를 시계 방향으로 돌고 꼭지까지의 거리는 그대로다', (side) => {
    const turn = new TurnMotion();
    run(turn, 1.5, true);
    expect(turn.holding).toBe(true);
    const before = goalOf(turn, side);
    expect(turn.carry(0.4)).toBeCloseTo(0.4);
    const after = goalOf(turn, side);
    const [a, b] = [sub(before.wrist, knob), sub(after.wrist, knob)];
    expect(length(b)).toBeCloseTo(length(a), 5);
    expect(b[1]).toBeCloseTo(a[1], 5);
    // 위에서 보아 시계 방향은 위쪽 축으로 - 회전이다
    expect(Math.atan2(cross(a, b)[1], a[0] * b[0] + a[2] * b[2])).toBeCloseTo(-0.4, 4);
    expect(dot(after.forward, after.palm)).toBeCloseTo(0, 5);
    expect(after.shape.index[1]).toBeCloseTo(PINCH.index[1], 2);
  });
  it('두 손의 집는 자세는 좌우가 거울처럼 맞는다', () => {
    const turn = new TurnMotion();
    run(turn, 1.5, true);
    const [left, right] = ARM_SIDES.map((side) => goalOf(turn, side));
    near(right.wrist, [-left.wrist[0], left.wrist[1], left.wrist[2]]);
    near(right.palm, [-left.palm[0], left.palm[1], left.palm[2]]);
  });
  it('손목이 끝까지 돌면 손을 떼고 되돌아가 다시 집는다', () => {
    const turn = new TurnMotion();
    run(turn, 1.5, true);
    expect(turn.carry(1)).toBeCloseTo(TURN_REACH);
    expect(turn.holding).toBe(false);
    expect(turn.carry(1)).toBe(0);
    run(turn, 1.2, true);
    expect(turn.holding).toBe(true);
    expect(turn.twist).toBeLessThan(-TURN_REACH * 0.7);
  });
  it('놓으면 쉬는 자세로 돌아온다', () => {
    const turn = new TurnMotion();
    run(turn, 1.5, true);
    turn.carry(0.5);
    run(turn, 2.5, false);
    expect(turn.twist).toBeCloseTo(0, 2);
    near(goalOf(turn, 'left').wrist, new ArmsMotion().goal('left').wrist, 3);
  });
});
