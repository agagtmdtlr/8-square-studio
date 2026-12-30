import { describe, expect, it } from 'vitest';
import { POND_MATERIAL } from './graphics/gpu/pondMaterial';
import { MAX_RAIN } from './graphics/gpu/rainSplashes';
import { POND_TUNING, TUNED } from './tuning';
import { startCamera } from './index';

describe('빗방울 못', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(POND_TUNING.problems).toEqual([]);
  });

  it('재질 값 이름이 튜닝과 겹치지 않고 모두 기본값이 있다', () => {
    const names = POND_MATERIAL.params!.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    expect(TUNED.rain.count).toBeGreaterThan(0);
    expect(TUNED.rain.count).toBeLessThanOrEqual(MAX_RAIN);
  });

  it('시작 카메라는 물 위에서 아래를 본다', () => {
    const camera = startCamera();
    expect(camera.pitch).toBeLessThan(0);
  });
});
