import { describe, expect, it } from 'vitest';
import { QUAT_IDENTITY, quatFromEuler, quatRotateVec3, type Quat, type Vec3 } from '../../lib/math/math';
import { SampleTurns, TURN } from './turn';

const IDLE = quatFromEuler(0, 0.3, 0.1);
const FRONT: Vec3 = [0, 0, 1];
const run = (turns: SampleTurns, seconds: number, idle: (i: number) => Quat = () => IDLE) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) turns.advance(1 / 60, idle);
};
const near = (a: Quat, b: Quat) => Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);

describe('샘플 돌려 보기', () => {
  it('가만히 두면 제 자세를 따른다', () => {
    const turns = new SampleTurns(2);
    run(turns, 0.1);
    expect(near(turns.pose(0), IDLE)).toBeCloseTo(1, 6);
  });

  it('오른쪽으로 끌면 앞면이 오른쪽으로, 아래로 끌면 앞면이 아래로 돈다. 다른 샘플은 그대로다', () => {
    const turns = new SampleTurns(2);
    turns.advance(1 / 60, () => QUAT_IDENTITY);
    turns.grab(0);
    turns.drag(50, 0);
    turns.advance(1 / 60, () => QUAT_IDENTITY);
    expect(quatRotateVec3(turns.pose(0), FRONT)[0]).toBeGreaterThan(0.4);
    turns.drag(-50, 50);
    turns.advance(1 / 60, () => QUAT_IDENTITY);
    expect(quatRotateVec3(turns.pose(0), FRONT)[1]).toBeLessThan(-0.4);
    expect(near(turns.pose(1), QUAT_IDENTITY)).toBeCloseTo(1, 6);
  });

  it('반 바퀴 돌려 뒷면을 볼 수 있다', () => {
    const turns = new SampleTurns(1);
    turns.grab(0);
    turns.drag(Math.PI / TURN.sensitivity, 0);
    turns.advance(1 / 60, () => IDLE);
    expect(quatRotateVec3(turns.pose(0), FRONT)[2]).toBeCloseTo(-1, 5);
  });

  it('놓으면 끌던 쪽으로 조금 더 돌고, 머물다가 제 자세로 돌아온다', () => {
    const turns = new SampleTurns(1);
    turns.advance(1 / 60, () => QUAT_IDENTITY);
    turns.grab(0);
    turns.drag(20, 0);
    turns.advance(1 / 60, () => IDLE);
    const released = quatRotateVec3(turns.pose(0), FRONT)[0];
    turns.release(100, 0);
    run(turns, 3);
    const rested = turns.pose(0);
    expect(quatRotateVec3(rested, FRONT)[0]).toBeGreaterThan(released + 0.1);
    run(turns, 1);
    expect(near(turns.pose(0), rested)).toBeCloseTo(1, 4);
    run(turns, TURN.hold - 4 + TURN.back + 0.1);
    expect(near(turns.pose(0), IDLE)).toBeCloseTo(1, 6);
  });

  it('빈 곳을 끌면 모두 같은 각도로 모여 돌고, 저마다의 자세로 돌아간다', () => {
    const idle = (i: number) => quatFromEuler(0, i * 0.4 - 0.4, 0);
    const turns = new SampleTurns(3);
    turns.advance(1 / 60, idle);
    turns.grab(null);
    turns.drag(60, 30);
    run(turns, 1, idle);
    expect(near(turns.pose(0), turns.pose(2))).toBeCloseTo(1, 6);
    turns.release();
    run(turns, TURN.hold + TURN.back + 0.2, idle);
    for (let i = 0; i < 3; i++) expect(near(turns.pose(i), idle(i))).toBeCloseTo(1, 6);
  });

  it('함께 돌리던 중 하나를 잡으면 그것만 이어서 돈다', () => {
    const turns = new SampleTurns(2);
    turns.grab(null);
    turns.drag(80, 0);
    run(turns, 1);
    turns.release();
    const shared = turns.pose(0);
    turns.grab(0);
    turns.drag(40, 0);
    run(turns, 0.5);
    expect(near(turns.pose(1), shared)).toBeCloseTo(1, 4);
    expect(near(turns.pose(0), shared)).toBeLessThan(0.99);
    expect(turns.size(0)).toBeCloseTo(TURN.grow, 2);
    expect(turns.size(1)).toBeCloseTo(1, 2);
  });

  it('처음 자세로 바로 돌려보낼 수 있다 (하나 또는 모두)', () => {
    const turns = new SampleTurns(2);
    turns.grab(null);
    turns.drag(80, 40);
    run(turns, 0.5);
    turns.release();
    turns.home(null);
    run(turns, TURN.back + 0.1);
    for (let i = 0; i < 2; i++) expect(near(turns.pose(i), IDLE)).toBeCloseTo(1, 6);
  });
});
