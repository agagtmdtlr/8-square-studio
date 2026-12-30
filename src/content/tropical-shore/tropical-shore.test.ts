import { describe, expect, it } from 'vitest';
import { SHORE_TUNING } from './tuning';
import { SHORE_MATERIAL } from './graphics/gpu/shoreMaterial';
import { shoreToWorld, walkerAt, worldToShore, WALK } from './world';
import { startCamera } from './index';

describe('열대 해변', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(SHORE_TUNING.problems).toEqual([]);
  });

  it('재질 값 이름이 겹치지 않는다', () => {
    const names = SHORE_MATERIAL.params!.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('해변 좌표와 월드 좌표가 서로 되돌아간다', () => {
    const [x, z] = shoreToWorld(7, 12);
    const [u, v] = worldToShore(x, z);
    expect(u).toBeCloseTo(7, 6);
    expect(v).toBeCloseTo(12, 6);
  });

  it('걷는 사람은 길 안에서 오가며 끝에서 선다', () => {
    for (let t = 0; t < 200; t += 0.7) {
      const w = walkerAt(t);
      expect(Math.abs(w.u)).toBeLessThanOrEqual(WALK.half + 1e-9);
    }
    const length = (WALK.half * 2) / WALK.speed;
    expect(walkerAt(length + 1).stride).toBe(0);
    expect(walkerAt(length / 2).dir).toBe(1);
    expect(walkerAt(length + 2.5 + length / 2).dir).toBe(-1);
  });

  it('시작 카메라는 아래를 본다', () => {
    expect(startCamera().pitch).toBeLessThan(0);
  });
});
