import { describe, expect, it } from 'vitest';
import { lintWgsl } from '../../lib/render/testing/wgslLint';
import { dot, type Vec3 } from '../../lib/math/math';
import { SEA_MATERIAL } from './graphics/gpu/seaMaterial';
import { SIM_VIEWS } from './graphics/gpu/simView';
import { CAUSTICS_WGSL, FIELD, FIELD_COUNT, FIELD_WGSL, GRID, GRID_COUNT, PARTICLE_BYTES, SIM_WGSL, WORKGROUP } from './graphics/gpu/waterSim.wgsl';
import { STAGES } from './stages';
import { REST_DENSITY, startPositions, Tank, TANK_CELLS, TANK_SIZE } from './tank';
import { squareSeaTech } from './tech';
import { kernel } from './tech/kernelFigure';
import { SEA_TUNING, TUNED } from './tuning';

const STILL = { degrees: 0, seconds: 3, gravity: 6 };
const run = (tank: Tank, seconds: number, settings = STILL) => {
  for (let t = 0; t < seconds; t += 1 / 60) tank.step(1 / 60, settings);
};

describe('네모난 바다', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(SEA_TUNING.problems).toEqual([]);
    expect(TUNED.motion.gravity).toBeGreaterThan(0);
  });

  it('셰이더 글에 오타가 없고 재질 값 이름이 겹치지 않는다', () => {
    for (const code of [SIM_WGSL, FIELD_WGSL, CAUSTICS_WGSL]) expect(lintWgsl(code)).toEqual([]);
    const names = SEA_MATERIAL.params.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('물기둥은 수조 안에서 쉬는 밀도로 시작하고 저장 버퍼 한도에 든다', () => {
    const at = startPositions();
    const count = at.length / 3;
    expect(at.every((v, i) => v >= 0 && v <= TANK_CELLS[i % 3])).toBe(true);
    // 가라앉으면 수조의 3분의 1에서 반쯤 찬다
    const height = count / REST_DENSITY / (TANK_CELLS[0] * TANK_CELLS[2]);
    expect(height / TANK_CELLS[1]).toBeGreaterThan(0.33);
    expect(height / TANK_CELLS[1]).toBeLessThan(0.55);
    expect(count * PARTICLE_BYTES).toBeLessThan(128 * 1024 * 1024);
  });

  it('시뮬레이션 보기마다 단계가 있고, 단계마다 보기가 있다', () => {
    expect(Object.keys(STAGES.stages).filter((name) => name.startsWith('sim-')).sort()).toEqual(Object.keys(SIM_VIEWS).sort());
  });

  it('기술 페이지의 버퍼 배치와 Workgroup 수가 지금 시뮬레이션과 같다', () => {
    const count = startPositions().length / 3;
    const layouts = new Map(squareSeaTech.stages.flatMap((s) => s.layouts ?? []).map((l) => [l.label, l]));
    expect(layouts.get('water particles')!.count).toBe(count);
    expect(layouts.get('water particles')!.fields.reduce((sum, f) => sum + f.bytes, 0)).toBe(PARTICLE_BYTES);
    expect(layouts.get('water grid')).toMatchObject({ count: GRID_COUNT, index: `x + ${GRID[0]} * (y + ${GRID[1]} * z)` });
    expect(layouts.get('water field')).toMatchObject({ count: FIELD_COUNT, index: `x + ${FIELD[0]} * (y + ${FIELD[1]} * z)` });
    const groups = (n: number) => Math.ceil(n / WORKGROUP).toLocaleString('en-US');
    const [step, density] = squareSeaTech.stages.flatMap((s) => s.tables ?? []).map((t) => t.rows.map((row) => row[1].split(' ').at(-1)));
    expect(step).toEqual([GRID_COUNT, count, count, GRID_COUNT, count].map(groups));
    expect(density).toEqual([FIELD_COUNT, count, FIELD_COUNT, FIELD_COUNT, FIELD_COUNT, FIELD_COUNT].map(groups));
  });

  it('입자가 둘레 칸에 나누는 몫은 더하면 1이고 칸 경계에서 이어진다', () => {
    for (const x of [3, 3.2, 3.5, 3.999]) expect(kernel(x).reduce((a, b) => a + b)).toBeCloseTo(1);
    const [before, after] = [kernel(4 - 1e-6), kernel(4)];
    expect(before[1]).toBeCloseTo(after[0], 4);
    expect(before[2]).toBeCloseTo(after[1], 4);
  });

  it('가만히 둔 수조의 물은 아래로만 끌린다', () => {
    const tank = new Tank();
    run(tank, 1);
    expect(tank.force[0]).toBeCloseTo(0);
    expect(tank.force[1]).toBeLessThan(0);
    expect(tank.force[2]).toBeCloseTo(0);
  });

  it('오른쪽으로 기울이면 물이 오른쪽으로, 앞으로 기울이면 앞으로 쏠리고, 놓으면 돌아온다', () => {
    const tank = new Tank();
    tank.tilt(1, 0);
    run(tank, 2);
    expect(tank.force[0]).toBeGreaterThan(0.02);
    // 오른쪽 아래 모서리가 내려간다
    expect(tank.axes[0][1]).toBeLessThan(0);
    tank.tilt(0, 1);
    run(tank, 2);
    expect(tank.force[2]).toBeGreaterThan(0.02);
    expect(tank.axes[2][1]).toBeLessThan(0);
    tank.tilt(0, 0);
    run(tank, 3);
    expect(Math.abs(tank.force[0]) + Math.abs(tank.force[2])).toBeLessThan(1e-3);
  });

  it('세 축은 늘 직각인 단위 벡터다', () => {
    const tank = new Tank();
    tank.tilt(0.7, -0.6);
    run(tank, 1);
    const [x, y, z] = tank.axes;
    for (const v of [x, y, z]) expect(dot(v, v)).toBeCloseTo(1);
    for (const [a, b] of [[x, y], [y, z], [z, x]] as const) expect(dot(a, b)).toBeCloseTo(0);
  });

  it('밀면 물이 반대로 쏠렸다가 수조가 제자리로 돌아오고, 다음에는 반대쪽으로 민다', () => {
    const tank = new Tank();
    tank.shove();
    tank.step(1 / 60, STILL);
    const first = Math.sign(tank.force[0]);
    expect(Math.sign(tank.offset)).toBe(-first);
    run(tank, 3);
    expect(tank.offset).toBeCloseTo(0, 3);
    tank.shove();
    tank.step(1 / 60, STILL);
    expect(Math.sign(tank.force[0])).toBe(-first);
  });

  it('시선이 수조에 닿을 때만 잡히고, 끄는 쪽으로 젓다가 놓으면 멈춘다', () => {
    const tank = new Tank();
    const eye: Vec3 = [0, TANK_SIZE[1] / 2, 5];
    expect(tank.hit(eye, [0, 0, -1])).toBe(true);
    expect(tank.hit(eye, [1, 0, 0])).toBe(false);
    tank.grip({ origin: eye, direction: [0, 0, -1] }, 1 / 60);
    tank.grip({ origin: eye, direction: [0.02, 0, -1] }, 1 / 60);
    expect(tank.stir.velocity[0]).toBeGreaterThan(0);
    expect(tank.stir.hold).toBeGreaterThan(0);
    tank.grip(null, 1 / 60);
    expect(tank.stir.hold).toBe(0);
  });
});
