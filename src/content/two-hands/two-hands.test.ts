import { describe, expect, it } from 'vitest';
import { SKIN_MATERIAL } from '../../lib/arms/skinMaterial';
import { assembleShader, MaterialRegistry, ShaderLibrary } from '../../lib/render';
import { lintWgsl } from '../../lib/render/testing/wgslLint';
import { SHARED_CHUNKS } from '../../lib/shading/wgsl/install';
import { ButtonState, CAP, inSight, pickTarget } from './button';
import { BUTTON_MATERIAL } from './graphics/gpu/buttonModel';
import { FLOOR_MATERIAL } from './graphics/gpu/floorMaterial';
import { leverGrip, LeverState } from './lever';
import { HANDS_TUNING } from './tuning';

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
