import { describe, expect, it } from 'vitest';
import { SHORE_TUNING } from './tuning';
import { SHORE_MATERIAL } from './graphics/gpu/shoreMaterial';
import { shoreToWorld, walkerAt, worldToShore, WALK } from './world';
import { PALM, palmGeometry } from './graphics/gpu/palmGeometry';
import { PALM_COUNT, PALM_MATERIAL } from './graphics/gpu/palmMaterial';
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

  it('야자 모양은 줄기 한 대와 잎 열 장(잎자루와 잎살)이고 꼭짓점 색이 부위를 알린다', () => {
    const geometry = palmGeometry();
    const position = geometry.getAttribute('position')!;
    const color = geometry.getAttribute('color')!;
    const trunk = PALM.trunkSides * PALM.trunkRings;
    const frond = PALM.fronds * ((PALM.rachisSegments + 1) * 2 + PALM.leafletsPerSide * 2 * 3);
    expect(position.count).toBe(trunk + frond);
    expect(color.count).toBe(position.count);
    // 줄기 꼭짓점의 부위 값(알파)은 0, 잎은 1
    expect(color.array[3]).toBe(0);
    expect(color.array[trunk * 4 + 3]).toBe(1);
  });

  it('야자 재질은 땅 재질과 같은 이름의 값을 쓰고 그루 수가 양수다', () => {
    expect(PALM_COUNT).toBeGreaterThan(0);
    const names = PALM_MATERIAL.params!.map((p) => p.name);
    for (const name of ['hill', 'forest', 'frond', 'gold']) expect(names).toContain(name);
    expect(SHORE_MATERIAL.params!.map((p) => p.name)).toEqual(expect.arrayContaining(names));
  });
});
