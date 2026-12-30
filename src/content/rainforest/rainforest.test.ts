import { describe, expect, it } from 'vitest';
import { FOREST_MATERIAL } from './graphics/gpu/forestMaterial';
import { PERSON_AT, WALL_Z } from './graphics/gpu/forestGpuScene';
import { FOREST_TUNING } from './tuning';
import { startCamera } from './index';

describe('우림 물가', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(FOREST_TUNING.problems).toEqual([]);
  });

  it('재질 값 이름이 겹치지 않는다', () => {
    const names = FOREST_MATERIAL.params!.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('사람은 벽 앞에 있고 시작 카메라는 숲을 마주 본다', () => {
    expect(PERSON_AT[2]).toBeGreaterThan(-WALL_Z);
    const camera = startCamera();
    expect(camera.pitch).toBeGreaterThan(0);
  });
});
