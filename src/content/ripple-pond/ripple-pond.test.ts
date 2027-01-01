import { describe, expect, it } from 'vitest';
import { POND_MATERIAL } from './graphics/gpu/pondMaterial';
import { MAX_RAIN } from './graphics/gpu/rainSplashes';
import { courtyardGeometry } from './objects/courtyard';
import { CAMERA_BOX, CURB, insideCourtyard, POOL, TREES, WALL } from './objects/layout';
import { pondPlants } from './objects/plants';
import { pondMix } from './sound/pondSound';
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

  it('카메라는 담·바닥·물을 뚫지 않는 상자에 머문다', () => {
    expect(insideCourtyard([100, -50, 100])).toEqual([CAMERA_BOX.max[0], CAMERA_BOX.min[1], CAMERA_BOX.max[2]]);
    expect(insideCourtyard([-100, 50, -100])).toEqual([CAMERA_BOX.min[0], CAMERA_BOX.max[1], CAMERA_BOX.min[2]]);
    const start = startCamera().position;
    expect(insideCourtyard(start)).toEqual([...start]);
    expect(CAMERA_BOX.min[1]).toBeGreaterThan(CURB.height + 0.1);
    expect(CAMERA_BOX.max[1]).toBeLessThan(WALL.height);
  });

  it('붙박이가 못을 빈틈없이 두르고 물 위로는 들어오지 않는다', () => {
    const { min, max } = courtyardGeometry().boundingBox;
    expect(min.x).toBeLessThan(WALL.minX);
    expect(max.z).toBeGreaterThan(WALL.maxZ);
    expect(min.y).toBeGreaterThanOrEqual(0);
    for (const tree of TREES) expect(tree.x > POOL.minX - CURB.width && tree.x < POOL.maxX + CURB.width && tree.z > POOL.minZ - CURB.width && tree.z < POOL.maxZ + CURB.width).toBe(false);
  });

  it('나뭇잎이 머리 속까지 차고 어느 잎도 검게 두지 않는다', () => {
    const { leaves, cards } = pondPlants();
    expect(cards).toBeGreaterThan(20000);
    expect(cards).toBeLessThan(60000);
    const color = leaves.attribute('color').array;
    let darkest = 1;
    for (let i = 3; i < color.length; i += 4) darkest = Math.min(darkest, color[i]);
    expect(darkest).toBeGreaterThanOrEqual(0.239);
  });

  it('비가 오면 소리가 나고 물에 가까울수록 방울이 크다', () => {
    const low = pondMix({ height: CAMERA_BOX.min[1], rain: 1 });
    const high = pondMix({ height: CAMERA_BOX.max[1], rain: 1 });
    expect(low.plops).toBeGreaterThan(high.plops);
    expect(pondMix({ height: 1, rain: 0 })).toEqual({ wash: 0, patter: 0, plops: 0 });
  });
});
