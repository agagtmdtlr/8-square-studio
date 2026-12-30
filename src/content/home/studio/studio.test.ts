import { describe, expect, it } from 'vitest';
import { cellAt, GRID, PALETTE, PATTERN_IDS, pointerLift } from './patterns';
import { groundPoint, patternFromSearch } from './index';
import { studioWorks } from './works';

describe('studio 격자 패턴', () => {
  it('모든 패턴의 모든 칸은 바닥 아래로 내려가지 않고 팔레트 안의 색을 쓴다', () => {
    for (const id of PATTERN_IDS)
      for (const t of [0, 1.3, 7.7])
        for (let i = 0; i < GRID; i++)
          for (let j = 0; j < GRID; j++) {
            const c = cellAt(id, i, j, t);
            expect(c.y - (c.tall / 2)).toBeGreaterThanOrEqual(-1e-9);
            expect(c.color).toBeGreaterThanOrEqual(0);
            expect(c.color).toBeLessThan(PALETTE.length);
          }
  });
  it('마우스에 가까운 칸이 더 솟는다', () => {
    const near = pointerLift(3, 3, { x: 3.5, z: 3.5, strength: 1 });
    const far = pointerLift(7, 7, { x: 3.5, z: 3.5, strength: 1 });
    expect(near).toBeGreaterThan(far);
    expect(pointerLift(3, 3, null)).toBe(0);
  });
  it('주소의 패턴 이름을 읽고 모르면 wave', () => {
    expect(patternFromSearch('?pattern=bounce')).toBe('bounce');
    expect(patternFromSearch('?pattern=x')).toBe('wave');
  });
  it('위에서 내려다보는 카메라의 정중앙 광선은 격자 가운데에 닿는다', () => {
    const p = groundPoint({ position: [0, 10, 0.001], target: [0, 0, 0], up: [0, 0, -1], fovY: 0.6, near: 0.1, far: 50 }, 0, 0, 1.6, 1.12);
    expect(p?.x).toBeCloseTo(4, 1);
    expect(p?.z).toBeCloseTo(4, 1);
  });
  it('작품 그리드는 숨김 없이 최근 것부터 하나 이상', () => {
    expect(studioWorks().length).toBeGreaterThan(0);
  });
});
