import { describe, expect, it } from 'vitest';
import type { CameraView } from '../../../runtime/frame';
import { BlockField, cellNoise, planePoint, targetHeight, visibleRange } from './field';
import { roomFromSearch, toneFromSearch } from './index';
import { LAYOUTS, roomView, screenMatrix, SCREENS } from './roomLayout';
import { titleCalm, titleCamera, titleCells, titleShape, TITLE_LEVEL } from './titleScene';
import { STUDIO_TUNING } from './tuning';
import { studioWorks } from './works';

const RANGE = { x0: -4, x1: 4, z0: -4, z1: 4 };

const unit = (v: readonly number[]): number[] => v.map((a) => a / Math.hypot(...v));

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
    for (const aspect of [0.42, 0.5, 1, 1.2, 4 / 3, 16 / 9, 32 / 9]) {
      const camera = titleCamera(aspect);
      for (const x of [-1, 1]) for (const y of [-1, 1]) expect(planePoint(camera, x, y, aspect)).not.toBeNull();
      const r = visibleRange(camera, aspect);
      expect(Math.max(r.x1 - r.x0, r.z1 - r.z0)).toBeLessThan(184);
    }
  });

  it('회사 이름은 PC 창과 세로 휴대폰 비율마다 화면 안에 들고, 캐릭터가 한 칸을 대신한다', () => {
    for (const aspect of [9 / 21, 390 / 844, 9 / 16, 3 / 4, 1, 1.19, 1.2, 4 / 3, 16 / 10, 16 / 9, 21 / 9]) {
      const shape = titleShape(aspect);
      const cells = titleCells(shape);
      expect(cells.filter((cell) => cell.mascot)).toHaveLength(1);
      for (const cell of cells) expect(titleCalm(shape, cell.x, cell.z)).toBe(1);
      // 큐브의 여덟 모서리를 화면 자리(-1~1)로 옮겨 본다
      const { position: p, target: t, fovY } = titleCamera(aspect);
      const f = unit([t[0] - p[0], t[1] - p[1], t[2] - p[2]]);
      const r = unit([-f[2], 0, f[0]]);
      const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
      const at = (d: readonly number[], a: readonly number[]): number => d[0] * a[0] + d[1] * a[1] + d[2] * a[2];
      let edge = 0;
      for (const cell of cells)
        for (const x of [-0.5, 0.5]) for (const y of [0, 1]) for (const z of [-0.5, 0.5]) {
          const d = [cell.x + x - p[0], TITLE_LEVEL + cell.y + y - p[1], cell.z + z - p[2]];
          const k = at(d, f) * Math.tan(fovY / 2);
          edge = Math.max(edge, Math.abs(at(d, r) / k / aspect), Math.abs(at(d, u) / k));
        }
      expect(edge, `비율 ${aspect}`).toBeLessThan(0.97);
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

  it('기술 페이지가 있는 작품에만 그 주소가 붙는다', () => {
    const works = studioWorks();
    expect(works.find((w) => w.href === '?content=sponza')?.tech).toBe('?tech=sponza');
    for (const w of works) if (w.tech !== null) expect(w.tech).toBe(w.href.replace('content=', 'tech='));
  });
});

describe('studio 방 사진 첫 화면', () => {
  it('기본이고, ?title=field면 블록 밭이다', () => {
    expect(roomFromSearch('')).toBe(true);
    expect(roomFromSearch('?title=field')).toBe(false);
  });

  it('어느 창 비율에서도 글자가 화면 안에 들어온다', () => {
    // 글자가 차지하는 네모 (사진 픽셀)
    const wide = [200, 1290, 3760, 2130];
    const tall = [1640, -240, 3440, 2110];
    for (const aspect of [0.43, 0.46, 0.56, 0.6, 0.8, 1, 1.33, 1.6, 1.78, 2.37]) {
      const view = roomView(aspect);
      const [x0, y0, x1, y1] = view.shape === 'wide' ? wide : tall;
      expect(view.x).toBeLessThanOrEqual(x0);
      expect(view.x + view.width).toBeGreaterThanOrEqual(x1);
      expect(view.y).toBeLessThanOrEqual(y0);
      expect(view.y + view.height).toBeGreaterThanOrEqual(y1);
      expect(view.width / view.height).toBeCloseTo(aspect);
      const [, top, , height] = LAYOUTS[view.shape].canvas;
      expect(view.y + view.height).toBeLessThanOrEqual(top + height);
    }
  });

  it('모니터 귀퉁이가 그림의 귀퉁이로 간다', () => {
    const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const corners of SCREENS) {
      const m = screenMatrix(corners);
      corners.forEach(([x, y], k) => {
        const w = m[6] * x + m[7] * y + m[8];
        expect((m[0] * x + m[1] * y + m[2]) / w).toBeCloseTo(uv[k][0]);
        expect((m[3] * x + m[4] * y + m[5]) / w).toBeCloseTo(uv[k][1]);
      });
    }
  });
});
