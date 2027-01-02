import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../lib/math/math';
import { SKIN_MATERIAL } from '../../lib/arms/skinMaterial';
import { assembleShader, MaterialRegistry, ShaderLibrary } from '../../lib/render';
import { lintWgsl } from '../../lib/render/testing/wgslLint';
import { SHARED_CHUNKS } from '../../lib/shading/wgsl/install';
import { BUTTON, ButtonState, CAP, inSight, pickTarget } from './button';
import { DIAL_STEP, DialState } from './dial';
import { WheelNotches } from './grabControls';
import { BUTTON_MATERIAL, ButtonModel } from './graphics/gpu/buttonModel';
import { knobGeometry } from './graphics/gpu/dialModel';
import { FLOOR_MATERIAL } from './graphics/gpu/floorMaterial';
import { leverGrip, LeverState } from './lever';
import { pullGrip, PullState } from './pull';
import { HANDS_TUNING } from './tuning';
import { canReach, keepInSight, REACH, standing, WALK, Walker } from './walk';

const STREAM = {
  stride: 32,
  attributes: [
    { semantic: 'position', format: 'float32x3', offset: 0 },
    { semantic: 'normal', format: 'float32x3', offset: 12 },
    { semantic: 'uv', format: 'float32x2', offset: 24 },
  ],
} as const;

describe('두 손', () => {
  it('버튼은 깊이 눌릴 때마다 한 번 켜지고 꺼지며, 다 올라와야 다시 눌린다', () => {
    const button = new ButtonState();
    const push = (share: number) => {
      for (let i = 0; i < 30; i++) button.step(1 / 60, CAP.travel * share);
      return button.lit;
    };
    expect([push(0.5), push(1), push(0.5), push(1), push(0), push(1)]).toEqual([false, true, true, true, true, false]);
  });

  it('버튼 쪽을 볼 때만 누르러 간다', () => {
    expect(inSight([0, -0.15, -0.55])).toBe(true);
    expect(inSight([0.5, -0.1, 0.2])).toBe(false);
    expect(inSight([0, 0.4, -0.5])).toBe(false);
  });

  it('가운데를 보면 제 쪽 것을, 한쪽을 보면 어느 손이든 그것을 잡는다', () => {
    const spots = (shift: number) => [{ name: 'button', at: [-0.11 + shift, -0.25, -0.55] }, { name: 'lever', at: [0.11 + shift, -0.2, -0.5] }] as const;
    expect([pickTarget('left', spots(0)), pickTarget('right', spots(0))]).toEqual(['button', 'lever']);
    expect([pickTarget('left', spots(-0.11)), pickTarget('right', spots(0.11))]).toEqual(['lever', 'button']);
    expect(pickTarget('left', spots(5))).toBe(null);
    // 다이얼이 더 있어도 가운데에서는 그대로이고, 다이얼 쪽을 보면 다이얼이다
    const three = (shift: number) => [...spots(shift), { name: 'dial', at: [0.27 + shift, -0.25, -0.55] }] as const;
    expect([pickTarget('left', three(0)), pickTarget('right', three(0))]).toEqual(['button', 'lever']);
    expect([pickTarget('left', three(-0.19)), pickTarget('right', three(-0.19))]).toEqual(['lever', 'dial']);
    expect([pickTarget('left', three(-0.27)), pickTarget('right', three(-0.27))]).toEqual(['dial', 'dial']);
  });

  it('레버는 쥔 동안만 밀리고, 놓으면 그 자리에 서며 가운데와 끝에서는 걸린다', () => {
    const lever = new LeverState();
    const run = (held: boolean, push = 0) => {
      for (let i = 0; i < 120; i++) lever.step(1 / 120, held, i ? 0 : push);
      return lever.at;
    };
    expect(run(false, 1)).toBeCloseTo(0);
    expect(run(true, 0.5)).toBeCloseTo(0.5, 2);
    expect(run(false)).toBeCloseTo(0.5, 2);
    expect(run(true, -0.4)).toBeCloseTo(0.1, 2);
    expect(run(false)).toBeCloseTo(0, 2);
    expect(run(true, -9)).toBeCloseTo(-1, 2);
    // 밀면 멀어지고 당기면 가까워진다
    expect(leverGrip(1)[2]).toBeLessThan(leverGrip(0)[2]);
    expect(leverGrip(-1)[2]).toBeGreaterThan(leverGrip(0)[2]);
  });

  it('보는 쪽으로 걷고, 조작판에 박히지 않고, 너무 멀리 가지 않는다', () => {
    const walk = (seconds: number, yaw: number, forward: number, strafe = 0, walker = new Walker()) => {
      for (let t = 0; t < seconds; t += 1 / 60) walker.step(1 / 60, yaw, forward, strafe, false, []);
      return walker.eye;
    };
    expect(walk(1, 0, -1)[2]).toBeGreaterThan(1);
    expect(walk(1, 0, 0, 1)[0]).toBeGreaterThan(1);
    expect(walk(1, Math.PI / 2, 1)[0]).toBeLessThan(-1);
    const front = walk(5, 0, 1);
    expect(front[2] + 0.58 - 0.08 * Math.cos(0.5)).toBeCloseTo(WALK.clear, 2);
    expect(Math.hypot(walk(9, 0, -1)[0], walk(9, 0, -1)[2] + 0.58)).toBeCloseTo(WALK.room, 2);
  });

  it('잡은 동안은 손이 닿는 데까지만 걷고, 조금 멀면 다가선다', () => {
    const walker = new Walker();
    const run = (seconds: number, forward: number, strafe: number, held = true) => {
      for (let t = 0; t < seconds; t += 1 / 60) walker.step(1 / 60, 0, forward, strafe, false, held ? [BUTTON.at] : []);
      return standing(walker.eye, BUTTON.at);
    };
    expect(run(3, -1, 0).distance).toBeLessThan(REACH.near + 0.01);
    expect(Math.abs(run(3, 0, 1).side)).toBeLessThan(REACH.side + 0.02);
    walker.eye = [-0.11, 1.62, 0.45];
    expect(canReach(walker.eye, BUTTON.at)).toBe(true);
    expect(run(0.6, 0, 0).distance).toBeLessThan(REACH.near + 0.01);
    run(1, -1, 0, false);
    expect(canReach(walker.eye, BUTTON.at)).toBe(false);
    expect(canReach([0, 1.62, -1.2], BUTTON.at)).toBe(false);
  });

  it('잡은 것에서 시선이 크게 벗어나지 않고, 가까이 볼 때는 그대로 둔다', () => {
    const eye: Vec3 = [0, 1.62, 0];
    expect(keepInSight(0.2, -0.3, eye, BUTTON.at)).toEqual({ yaw: expect.closeTo(0.2), pitch: -0.3 });
    const away = keepInSight(-2, 1, eye, BUTTON.at);
    expect(away.yaw).toBeGreaterThan(-0.7);
    expect(away.pitch).toBeLessThan(0.2);
    // 여러 바퀴 돈 뒤에도 가까운 쪽으로 막는다
    expect(keepInSight(2 * Math.PI, -0.3, eye, BUTTON.at).yaw).toBeCloseTo(2 * Math.PI);
  });

  it('당기는 레버는 쥔 동안 당겨지고, 놓으면 제자리로 돌아가며, 돌아가는 중에 다시 쥐면 거기서 이어진다', () => {
    const pull = new PullState();
    const run = (held: boolean, by = 0, steps = 180) => {
      for (let i = 0; i < steps; i++) pull.step(1 / 120, held, i ? 0 : by);
      return pull.at;
    };
    expect(run(false, 1)).toBe(0);
    expect(run(true, 0.6)).toBeCloseTo(0.6, 2);
    expect(run(true, 9)).toBeCloseTo(1, 2);
    const half = run(false, 0, 12);
    expect(half).toBeLessThan(0.95);
    expect(Math.abs(run(true) - half)).toBeLessThan(0.05);
    expect(run(false)).toBeCloseTo(0, 2);
    // 당기면 몸 쪽으로 내려온다
    expect(pullGrip(1)[2]).toBeGreaterThan(pullGrip(0)[2] + 0.08);
    expect(pullGrip(1)[1]).toBeLessThan(pullGrip(0)[1]);
  });

  it('다이얼은 쥔 채 굴린 휠 한 칸에 눈금 하나씩 돌고, 끝에서 서고, 놓으면 그 자리에 선다', () => {
    const dial = new DialState();
    const run = (held: boolean, notches: number, carry = (by: number) => by, steps = 120) => {
      for (let i = 0; i < steps; i++) dial.step(1 / 120, held, i ? 0 : notches, carry);
      return dial.angle / DIAL_STEP;
    };
    expect(run(false, 1)).toBe(0);
    expect(run(true, 1, () => 0)).toBe(0);
    run(false, 0);
    expect(run(true, 1)).toBeCloseTo(1, 2);
    expect(run(true, -3)).toBeCloseTo(-2, 2);
    // 돌다가 놓으면 그 자리, 다시 쥐기만 해서는 움직이지 않는다
    const between = run(true, 1, undefined, 6);
    expect(run(false, 2)).toBe(between);
    expect(run(true, 0)).toBe(between);
    expect(run(true, 99)).toBeCloseTo(5, 2);
    expect(dial.share).toBeCloseTo(1, 2);
  });

  it('휠은 배율이 달라도 한 칸씩 세고, 터치패드의 잔값은 모아서 센다', () => {
    const wheel = new WheelNotches();
    const roll = (...deltas: number[]) => {
      for (const delta of deltas) wheel.add(delta, 0);
      return wheel.take();
    };
    expect([roll(-100), roll(120), roll(-80), roll(-300), roll()]).toEqual([1, -1, 1, 3, 0]);
    expect(roll(...Array<number>(11).fill(-20))).toBe(2);
    wheel.add(3, 1);
    expect(wheel.take()).toBe(-1);
  });

  it('조작판 모델이 지어지고 움직인다', () => {
    const model = new ButtonModel();
    model.sync(1, 1, 1, 0, 0, [1, 0, 0], 1);
    expect(model.root.children.length).toBe(2);
  });

  it('꼭지의 법선은 바깥을 보고 면의 도는 방향과 맞는다', () => {
    const knob = knobGeometry();
    const [p, n, index] = [knob.attribute('position').array, knob.attribute('normal').array, knob.index!];
    let wrong = 0;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((x) => p[index[i + k] * 3 + x]));
      const [u, v] = [b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])];
      const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (face.reduce((sum, x, k) => sum + x * n[index[i] * 3 + k], 0) < 0) wrong++;
    }
    expect(wrong).toBe(0);
    const side = 10 * (36 * 10 + 1);
    expect(p[side * 3] * n[side * 3] + p[side * 3 + 2] * n[side * 3 + 2]).toBeGreaterThan(0);
  });

  it('값 파일이 튜닝 페이지와 맞는다', () => {
    expect(HANDS_TUNING.problems).toEqual([]);
  });

  it('조립한 셰이더가 GPU 없는 WGSL 검사를 통과한다 (색·깊이 보기)', () => {
    const library = new ShaderLibrary();
    for (const chunk of SHARED_CHUNKS) library.register(chunk, true);
    const registry = new MaterialRegistry();
    for (const type of [FLOOR_MATERIAL, BUTTON_MATERIAL, SKIN_MATERIAL]) {
      const entry = registry.register(type);
      for (const flavor of ['color', 'depth'] as const) {
        const code = assembleShader({ entry, streams: [STREAM], defines: [], library, flavor });
        expect(lintWgsl(code), `${type.name} ${flavor}`).toEqual([]);
      }
    }
  });
});
