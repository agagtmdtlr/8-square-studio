import { describe, expect, it } from 'vitest';
import type { CameraView } from '../../../runtime/frame';
import { BlockField, cellNoise, planePoint, targetHeight, viewTest, visibleRange } from './field';
import { toneFromSearch } from './index';
import { titleCalm, titleCamera, titleCells } from './titleScene';
import { STUDIO_TUNING } from './tuning';
import { studioWorks } from './works';

const RANGE = { x0: -4, x1: 4, z0: -4, z1: 4 };

describe('studio 블록 밭', () => {
  it('목표 높이는 늘 범위 안이고 멀리 떨어진 칸에서도 이어진다', () => {
    for (const t of [0, 3.7, 500])
      for (const at of [0, -900, 12000])
        for (let k = 0; k < 40; k++) {
          const h = targetHeight(at + k, at - k * 3, t);
          expect(h).toBeGreaterThanOrEqual(0);
          expect(h).toBeLessThan(2.2);
        }
    expect(cellNoise(3, 4)).toBe(cellNoise(3, 4));
  });

  it('오래 돌려도 높이가 튀지 않는다', () => {
    const field = new BlockField();
    for (let k = 0; k < 60 * 20; k++) field.advance(1 / 60, RANGE, null);
    const cells = field.cells(RANGE);
    for (let i = cells.i0; i <= cells.i1; i++)
      for (let j = cells.j0; j <= cells.j1; j++) {
        expect(field.height(i, j)).toBeGreaterThan(-0.4);
        expect(field.height(i, j)).toBeLessThan(3);
      }
  });

  it('마우스 아래와 누른 자리의 블록이 그냥 둔 것보다 솟는다', () => {
    const [calm, held, tapped] = [new BlockField(), new BlockField(), new BlockField()];
    tapped.tap({ x: 0, z: 0 });
    for (let k = 0; k < 30; k++) {
      calm.advance(1 / 60, RANGE, null);
      held.advance(1 / 60, RANGE, { x: 0, z: 0 });
      tapped.advance(1 / 60, RANGE, null);
    }
    expect(held.height(0, 0)).toBeGreaterThan(calm.height(0, 0) + 0.3);
    const ring = (f: BlockField) => [1, 2, 3].reduce((sum, i) => sum + f.height(i, 0), 0);
    expect(ring(tapped)).toBeGreaterThan(ring(calm) + 0.2);
  });

  it('내려다보는 카메라의 가운데 광선은 원점에 닿는다', () => {
    const camera: CameraView = { position: [0, 10, 0], target: [0, 0, 0], up: [0, 0, -1], fovY: 0.6, near: 0.1, far: 50 };
    expect(planePoint(camera, 0, 0, 1.6)?.x).toBeCloseTo(0);
    expect(planePoint(camera, 1, 0, 1.6)?.x).toBeGreaterThan(1);
  });

  it('넓은 화면에서도 땅끝이 보이지 않고, 기억하는 칸(192) 안에 든다', () => {
    for (const aspect of [0.5, 4 / 3, 16 / 9, 32 / 9]) {
      const camera = titleCamera(aspect);
      for (const x of [-1, 1]) for (const y of [-1, 1]) expect(planePoint(camera, x, y, aspect)).not.toBeNull();
      const r = visibleRange(camera, aspect);
      expect(Math.max(r.x1 - r.x0, r.z1 - r.z0)).toBeLessThan(184);
    }
  });

  it('회사 이름은 PC 창 비율마다 화면 안에 들고, 캐릭터가 한 칸을 대신한다', () => {
    const cells = titleCells();
    expect(cells.filter((cell) => cell.mascot)).toHaveLength(1);
    for (const cell of cells) expect(titleCalm(cell.x, cell.z)).toBe(1);
    for (const aspect of [4 / 3, 16 / 10, 16 / 9, 21 / 9]) {
      const inside = viewTest(titleCamera(aspect), aspect, 0);
      for (const cell of cells.filter((c) => c.y === 0)) expect(inside(cell.x, cell.z)).toBe(true);
    }
  });

  it('저장한 튜닝 값이 스키마에 맞는다', () => {
    expect(STUDIO_TUNING.problems).toEqual([]);
  });

  it('밝기는 주소로 고르고, 작품 그리드는 비지 않는다', () => {
    expect(toneFromSearch('?tone=dark')).toBe('dark');
    expect(toneFromSearch('')).toBe('light');
    expect(studioWorks().length).toBeGreaterThan(0);
  });
});
