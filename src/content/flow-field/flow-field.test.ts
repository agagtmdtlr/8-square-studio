import { describe, expect, it } from 'vitest';
import { PARTICLE_STRIDE, stepParticles } from '../../lib/particles';
import { SurfaceBake, type VectorField } from '../../lib/vectorField';
import { FlowBrush, rayThrough } from './brush';
import { bakeFlow, FIELD_SHAPES, FieldSequence } from './fields';
import { bunny } from './shapes/bunny';
import { face } from './shapes/face';
import { teapot } from './shapes/teapot';
import { FLOW_FIELD_TUNING, TUNED } from './tuning';
import { WheelNotches } from './wheel';

const FLOWS = FIELD_SHAPES.filter((shape) => shape.flow);
const RING = FIELD_SHAPES.findIndex(({ name }) => name === 'ring');

/** 넘어가기가 끝날 때까지 돌린다 */
function settle(fields: FieldSequence): void {
  for (let i = 0; i < 5000 && fields.changing; i++) fields.step(0.1, 1, 0);
  expect(fields.changing).toBe(false);
}

describe('벡터 필드 파티클', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(FLOW_FIELD_TUNING.problems).toEqual([]);
  });

  it('공간을 채우는 흐름은 모두 유한한 값이고, 파티클이 상자 안에 머문다', () => {
    for (const { name, flow } of FLOWS) {
      const field = bakeFlow(flow!());
      expect(field.data.every(Number.isFinite), name).toBe(true);
      const count = 500;
      const state = new Float32Array(count * PARTICLE_STRIDE);
      for (let i = 0; i < 120; i++) stepParticles(state, field, TUNED.flow, 1 / 30);
      let inside = 0;
      for (let i = 0; i < count; i++) if ([0, 1, 2].every((k) => Math.abs(state[i * PARTICLE_STRIDE + k]) <= field.max[k])) inside++;
      expect(inside / count, name).toBeGreaterThan(0.97);
    }
  });

  it.each(FIELD_SHAPES.filter((shape) => shape.surface).map((shape) => [shape.name, shape.surface!] as const))(
    '%s: 파티클이 표면에 붙어 흐른다',
    (_, surface) => {
      const field: VectorField = surface().finish();
      expect(field.data.every(Number.isFinite)).toBe(true);
      const count = 400;
      const state = new Float32Array(count * PARTICLE_STRIDE);
      const motion = { ...TUNED.surface, spawn: 1 };
      for (let i = 0; i < 60; i++) stepParticles(state, field, motion, 1 / 60);
      let near = 0;
      let moving = 0;
      for (let o = 0; o < state.length; o += PARTICLE_STRIDE) {
        if (Math.abs(field.sample4([state[o], state[o + 1], state[o + 2]])[3]) < 0.3) near++;
        if (Math.hypot(state[o + 4], state[o + 5], state[o + 6]) > 0.5) moving++;
      }
      expect(near / count).toBeGreaterThan(0.93);
      expect(moving / count).toBeGreaterThan(0.85);
    },
    30_000,
  );

  it('모양의 안팎: 몸통 속은 음수, 바깥은 양수다', () => {
    for (const sdf of [teapot(), bunny(), face()]) {
      expect(sdf(0, 0, 0)).toBeLessThan(0);
      expect(sdf(0, 0, 11)).toBeGreaterThan(0);
    }
    // 유타 주전자의 손잡이 고리는 뚫려 있고, 손잡이와 주둥이는 차 있다
    expect(teapot()(-7.7, 0.6, 0)).toBeGreaterThan(0);
    expect(teapot()(-9.75, 0.8, 0)).toBeLessThan(0);
    expect(teapot()(8, 0.5, 0)).toBeLessThan(0);
  });

  it('난류로 흩어졌다가 다음 모양으로 모이고, 다 보이면 저절로 넘긴다', () => {
    const fields = new FieldSequence(RING);
    settle(fields);
    const ring = fields.sample([3, 1, 2]);
    fields.show(RING + 2);
    expect(fields.changing).toBe(true);
    // 넘어가기 시작한 순간에는 그대로다
    fields.sample([3, 1, 2]).forEach((v, k) => expect(v).toBeCloseTo(ring[k], 5));
    settle(fields);
    expect(fields.name).toBe('turbulence');
    fields.step(5, 2, 0);
    expect(fields.changing).toBe(false);
    fields.step(5, 2, 5);
    expect(fields.name).toBe('attractor');
  });

  it('모이는 중에 다른 모양을 고르면 끊기지 않고 되돌아 흩어진다', () => {
    const fields = new FieldSequence(RING);
    settle(fields);
    fields.show(RING + 2);
    for (let i = 0; i < 7; i++) fields.step(0.1, 1, 0);
    const before = fields.sample([3, 1, 2]);
    fields.show(RING);
    fields.sample([3, 1, 2]).forEach((v, k) => expect(v).toBeCloseTo(before[k], 5));
  });
});

describe('자유도', () => {
  it('클수록 표면에서 멀리 떠난다. 0이면 표면에 붙어 있다', () => {
    const ball = new SurfaceBake({ size: [33, 33, 33], min: [-8, -8, -8], max: [8, 8, 8] }, { distance: (x, y, z) => Math.hypot(x, y, z) - 5, guide: ([x, , z]) => [-z / 5, 0, x / 5], pull: 2.4, reach: 1.7 }).finish();
    const away = [0, 0.3, 0.6, 1].map((freedom) => {
      const state = new Float32Array(400 * PARTICLE_STRIDE);
      for (let i = 0; i < 90; i++) stepParticles(state, ball, { speed: 2.8, response: 0.05, life: [20, 20], spawn: 1, freedom }, 1 / 30);
      let sum = 0;
      for (let o = 0; o < state.length; o += PARTICLE_STRIDE) sum += Math.abs(Math.hypot(state[o], state[o + 1], state[o + 2]) - 5);
      return sum / 400;
    });
    expect(away[0]).toBeLessThan(0.1);
    for (let i = 1; i < away.length; i++) expect(away[i]).toBeGreaterThan(away[i - 1] * 1.3);
    expect(away[3]).toBeGreaterThan(0.8);
  });
});

describe('휠로 모양 넘기기', () => {
  const roll = (wheel: WheelNotches, deltaY: number, timeStamp: number, deltaMode = 0) => wheel.add({ deltaY, deltaMode, timeStamp });

  it('한 칸에 하나씩 세고, 잘게 오는 굴림은 한 칸이 찰 때까지 모은다', () => {
    const wheel = new WheelNotches();
    expect(roll(wheel, 100, 0)).toBe(1);
    expect(roll(wheel, 120, 1000)).toBe(1);
    expect(roll(wheel, 3, 2000, 1)).toBe(1);
    expect(roll(wheel, 300, 3000)).toBe(3);
    expect([0, 1, 2, 3, 4].map((i) => roll(wheel, 20, 4000 + i * 16))).toEqual([0, 0, 0, 0, 1]);
    // 쉬었거나 거꾸로 굴리면 모으던 것을 버린다
    expect(roll(wheel, 90, 5000)).toBe(0);
    expect(roll(wheel, 90, 6000)).toBe(0);
    expect(roll(wheel, -100, 6010)).toBe(-1);
  });

  it('화면 배율이 달라도 한 칸은 한 칸이다', () => {
    for (const ratio of [1, 1.25, 1.5, 1.75, 2]) {
      const wheel = new WheelNotches();
      for (let i = 0; i < 5; i++) expect(wheel.add({ deltaY: 100 / ratio, deltaMode: 0, timeStamp: i * 50 }, ratio), `배율 ${ratio}`).toBe(1);
    }
  });

  it('빨리 굴려도 끊기지 않고 마지막에 고른 모양으로 모이며, 앞으로도 돈다', () => {
    const fields = new FieldSequence(RING);
    settle(fields);
    let before = fields.sample([3, 1, 2]);
    for (const steps of [1, 1, 1, -1, -1, 1, 1]) {
      fields.turn(steps);
      fields.sample([3, 1, 2]).forEach((v, k) => expect(v).toBeCloseTo(before[k], 5));
      fields.step(0.02, 2.5, 14, 1);
      before = fields.sample([3, 1, 2]);
    }
    expect(fields.index).toBe((RING + 3) % FIELD_SHAPES.length);
    const back = new FieldSequence(0);
    back.turn(-1);
    expect(back.name).toBe(FIELD_SHAPES.at(-1)!.name);
  });

  it('고른 모양은 저절로 넘어갈 때보다 빨리 모인다', () => {
    const fields = new FieldSequence(RING);
    settle(fields);
    fields.pick(RING + 2);
    for (let i = 0; i < 13; i++) fields.step(0.1, 2.5, 0, 1);
    expect(fields.changing).toBe(false);
  });
});

describe('흐름을 휘젓는 붓', () => {
  it('시선이 움직일 때만 쓸고, 단추를 누르면 밀거나 모은다', () => {
    const brush = new FlowBrush();
    const step = (x: number, buttons = 0) => brush.step(1 / 60, [0, 0, 30], [x, 0, -1], buttons, TUNED.brush);
    expect(step(0).radius).toBe(0);
    expect(step(0).radius).toBe(0);
    expect(step(0.02).sweep[0]).toBeGreaterThan(0);
    for (let i = 0; i < 200; i++) step(0.02);
    expect(step(0.02).radius).toBe(0);
    for (let i = 0; i < 30; i++) step(0.02, 1);
    expect(step(0.02, 1).push).toBeGreaterThan(5);
    for (let i = 0; i < 90; i++) step(0.02, 2);
    expect(step(0.02, 2).push).toBeLessThan(0);
  });

  it('화면의 점을 지나는 시선은 가운데에서 카메라가 보는 쪽이다', () => {
    const ray = rayThrough(0, 0, [0, 0, -1], [1, 0, 0], 1, 1.6);
    ray.forEach((v, k) => expect(v).toBeCloseTo([0, 0, -1][k], 6));
    const corner = rayThrough(1, 1, [0, 0, -1], [1, 0, 0], 1, 1.6);
    expect(corner[0]).toBeGreaterThan(0);
    expect(corner[1]).toBeGreaterThan(0);
  });
});
