import { describe, expect, it } from 'vitest';
import { add, mat4LookAt, mat4Multiply, mat4PerspectiveZO, quatRotateVec3, type Vec3 } from '../../lib/math/math';
import { CLOUD_LIMIT } from './clouds';
import { CORD_TOP } from './cord';
import { moonAt } from './moon';
import { Swing, touchCord } from './swing';
import { TUNED } from './tuning';

const rules = TUNED.swing;
const FOOT = 1.05;
const RIGHT: Vec3 = [1, 0, 0];

describe('줄에 매달려 흔들리는 행성과 달', () => {
  it('건드리지 않으면 줄이 곧고 아무것도 움직이지 않는다', () => {
    const swing = new Swing();
    swing.step(1, rules);
    expect(swing.still).toBe(true);
    expect(swing.toPlanet([1, 2, 3])).toEqual([1, 2, 3]);
    const cord = swing.planet.cord([0, 0, 0], FOOT);
    for (const [x, , z] of cord) expect(Math.hypot(x, z)).toBe(0);
    expect(cord[0][1]).toBeCloseTo(FOOT);
    expect(cord[cord.length - 1][1]).toBeCloseTo(CORD_TOP);
  });

  it('민 쪽으로 먼저 갔다가 되돌아오고, 서서히 잦아들어 멈춘다', () => {
    const swing = new Swing();
    swing.push('planet', RIGHT, 1, 1.8, rules);
    swing.step(rules.period / 4, rules);
    const first = swing.planet.offset[0];
    expect(first).toBeGreaterThan(rules.reach * 0.6);
    swing.step(rules.period / 2, rules);
    expect(swing.planet.offset[0]).toBeLessThan(0);
    expect(Math.abs(swing.planet.offset[0])).toBeLessThan(first);
    expect(swing.moon.still).toBe(true);
    for (let i = 0; i < 60 * 60; i++) swing.step(1 / 60, rules);
    expect(swing.still).toBe(true);
    expect(swing.planet.offset).toEqual([0, 0, 0]);
  });

  it('프레임 간격이 달라도 같은 자리로 간다', () => {
    const [slow, fast] = [new Swing(), new Swing()];
    for (const swing of [slow, fast]) swing.push('moon', [0.3, 0, 1], 0.7, 2, rules);
    for (let i = 0; i < 10; i++) slow.step(0.1, rules);
    for (let i = 0; i < 240; i++) fast.step(1 / 240, rules);
    for (const i of [0, 2]) expect(slow.moon.offset[i]).toBeCloseTo(fast.moon.offset[i], 6);
  });

  it('아무리 건드려도 정한 거리를 넘지 않고 달이 구름에 닿지 않는다', () => {
    const swing = new Swing();
    const rest = moonAt(TUNED.moon);
    for (let i = 0; i < 2400; i++) {
      // 행성과 달을 서로 쪽으로 흔들리게 자꾸 민다
      if (i % 7 === 0) {
        swing.push('planet', rest, Math.sin(i), 1.6, rules);
        swing.push('moon', [-rest[0], 0, -rest[2]], 1, 1.6, rules);
      }
      swing.step(1 / 60, rules);
      expect(Math.hypot(...swing.planet.offset)).toBeLessThanOrEqual(rules.reach + 1e-9);
      expect(Math.hypot(...swing.toPlanet(add(rest, swing.moon.offset))) - TUNED.moon.size).toBeGreaterThan(CLOUD_LIMIT - 0.01);
    }
  });

  it('줄은 묶인 자리에서 떨어지지 않고, 튕기면 건드린 높이가 휜다', () => {
    const swing = new Swing();
    swing.push('planet', RIGHT, 1, 1.8, rules);
    swing.step(0.05, rules);
    const cord = swing.planet.cord([0, 0, 0], FOOT);
    const tied = add(swing.planet.offset, quatRotateVec3(swing.planet.rotation, [0, FOOT, 0]));
    cord[0].forEach((value, i) => expect(value).toBeCloseTo(tied[i], 9));
    const near = cord.reduce((a, b) => (Math.abs(b[1] - 1.8) < Math.abs(a[1] - 1.8) ? b : a));
    expect(near[0]).toBeGreaterThan(cord[0][0] + 0.02);
    expect(cord[cord.length - 1][0]).toBeCloseTo(0);
  });
});

describe('커서로 줄 건드리기', () => {
  const aspect = 1.6;
  const look = (eye: Vec3) => [...mat4Multiply(mat4PerspectiveZO(Math.PI / 6, aspect, 0.05, 40), mat4LookAt(eye, [0, 0, 0], [0, 1, 0]))];
  const eye: Vec3 = [0, 1, 5];
  const cord = new Swing().planet.cord([0, 0, 0], FOOT);

  it('줄을 가로지르면 닿고, 한쪽에서만 움직이면 닿지 않는다', () => {
    const touch = touchCord(cord, eye, look(eye), aspect, { x: -0.1, y: 0.9 }, { x: 0.1, y: 0.9 });
    expect(touch?.point[1]).toBeGreaterThan(FOOT);
    expect(touch?.side).toBeCloseTo(0.16, 2);
    expect(touchCord(cord, eye, look(eye), aspect, { x: 0.05, y: 0.9 }, { x: 0.3, y: 0.9 })).toBeNull();
    expect(touchCord(cord, eye, look(eye), aspect, { x: -0.1, y: 0 }, { x: 0.1, y: 0 })).toBeNull();
  });

  it('누르기는 줄 가까이면 닿는다', () => {
    const tap = { x: 0.01, y: 0.9 };
    expect(touchCord(cord, eye, look(eye), aspect, tap, tap, 0.025)).not.toBeNull();
    expect(touchCord(cord, eye, look(eye), aspect, tap, tap)).toBeNull();
  });

  it('행성 뒤로 넘어간 줄은 건드릴 수 없다', () => {
    const below: Vec3 = [0, -4.5, 2];
    const behind = touchCord(cord, below, look(below), aspect, { x: -0.1, y: 0.3 }, { x: 0.1, y: 0.3 });
    expect(behind).toBeNull();
  });
});
