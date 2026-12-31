import { describe, expect, it } from 'vitest';
import { FOREST_MATERIALS } from './graphics/gpu/forestMaterial';
import { PERSON_AT } from './graphics/gpu/forestGpuScene';
import { FOREST_TUNING } from './tuning';
import { startCamera } from './index';

describe('우림 물가', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(FOREST_TUNING.problems).toEqual([]);
  });

  it('재질 값 이름이 겹치지 않는다', () => {
    for (const type of FOREST_MATERIALS) {
      const names = type.params.map((p) => p.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('사람은 숲 가장자리 밖에 앉고 시작 카메라는 숲을 마주 본다', () => {
    expect(PERSON_AT[0]).toBeLessThan(-31);
    const camera = startCamera();
    expect(camera.pitch).toBeGreaterThan(0);
  });
});
