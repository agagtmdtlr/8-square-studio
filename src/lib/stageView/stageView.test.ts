import { describe, expect, it } from 'vitest';
import { MaterialRegistry } from '../render';
import { Material, Mesh, Scene } from '../scene';
import { Geometry } from '../geometry';
import { defineTuning } from '../tuning';
import { applyStage, HoldClock, openStage, stageName } from '.';

const VIEWABLE = { name: 'test.view', params: [{ name: 'channel', type: 'f32' as const }], defines: ['VIEW_NORMAL'], vertex: ['position' as const], shader: '@vertex fn vs() {} @fragment fn fs() {}' };
const PLAIN = { ...VIEWABLE, name: 'test.plain', params: [], defines: [] };

function world() {
  const materials = new MaterialRegistry();
  materials.register(VIEWABLE);
  materials.register(PLAIN);
  const a = new Mesh(new Geometry('a'), new Material('test.view'), 'leaf front');
  const b = new Mesh(new Geometry('b'), new Material('test.plain'), 'water');
  const scene = new Scene('test');
  scene.add(a, b);
  const disabled: string[] = [];
  return { a, b, disabled, render: { scenes: [scene], materials, tone: { kind: 0 as const }, disable: (name: string) => void disabled.push(name) } };
}

describe('단계 보기', () => {
  it('주소의 이름을 읽고, 튜닝 값을 넣고, 모르는 단계는 넘긴다', () => {
    expect(stageName('?content=a&stage=light')).toBe('light');
    expect(stageName('?content=a')).toBeNull();
    const tuning = defineTuning('stage-test', 'x.json', { water: { label: '물', params: { depth: { type: 'number', default: 1, min: 0, max: 2, step: 0.1, label: '깊이' } } } }, { water: { depth: 1 } });
    const set = { tuning, stages: { light: { tune: { water: { depth: 0 } } } } };
    expect(openStage(set, 'toString')).toBeNull();
    expect(openStage(set, 'light')).toBe(set.stages.light);
    expect(tuning.values.water.depth).toBe(0);
  });

  it('그 변형과 값을 등록한 재질에만 쓴다', () => {
    const { a, b, disabled, render } = world();
    applyStage({ defines: ['VIEW_NORMAL'], set: { channel: 3 }, off: ['shadow'] }, render);
    expect(a.material.defines()).toEqual([['VIEW_NORMAL', true]]);
    expect(a.material.get('channel')).toBe(3);
    expect(b.material.defines()).toEqual([]);
    expect(b.material.get('channel')).toBeUndefined();
    expect(disabled).toEqual(['shadow']);
  });

  it('이름으로 숨기거나 그것만 남긴다', () => {
    const { a, b, render } = world();
    applyStage({ hide: ['leaf*'] }, render);
    expect([a.visible, b.visible]).toEqual([false, true]);
    a.visible = true;
    applyStage({ only: ['leaf front'] }, render);
    expect([a.visible, b.visible]).toEqual([true, false]);
  });

  it('정한 시각까지만 고른 걸음으로 흐른다', () => {
    const clock = new HoldClock(0.05);
    const steps = [clock.step(), clock.step(), clock.step(), clock.step(), clock.step()];
    expect(steps.reduce((x, y) => x + y)).toBeCloseTo(0.05);
    expect(steps[4]).toBe(0);
    expect(clock.held).toBe(true);
    expect(HoldClock.fromUrl('?content=a')).toBeNull();
    expect(HoldClock.fromUrl('?hold=2')?.until).toBe(2);
  });
});
