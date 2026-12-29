import { describe, expect, it } from 'vitest';
import { BODY_RADIUS } from './cushion';
import { CATHODE_PIXEL, CATHODE_SHELL } from './shaders/constants';
import { cameraView, LABEL_DROP, LABEL_SIZE, LABEL_TEXT, labelRowV, labelScale, layoutFor, MATERIAL_STYLES, SPACING } from './styles';

const ASPECTS = [0.46, 0.75, 1, 1.5, 1.78, 2.4];
const perUnit = (width: number, height: number) => height / (2 * layoutFor(width / height).halfHeight);

describe('재질 격자의 자리', () => {
  it('스타일 아홉 가지가 겹치지 않는다', () => {
    expect(new Set(MATERIAL_STYLES.map((s) => s.id)).size).toBe(9);
    for (const aspect of ASPECTS) {
      const { centers } = layoutFor(aspect);
      expect(centers).toHaveLength(9);
      for (let i = 0; i < 9; i++)
        for (let j = 0; j < i; j++) expect(Math.hypot(centers[i][0] - centers[j][0], centers[i][1] - centers[j][1])).toBeGreaterThan(2 * BODY_RADIUS);
    }
  });

  it('가로 화면은 다섯과 넷, 세로 화면은 셋씩 세 줄이다', () => {
    const rows = (aspect: number) => {
      const count = new Map<number, number>();
      for (const [, y] of layoutFor(aspect).centers) count.set(y, (count.get(y) ?? 0) + 1);
      return [...count.values()];
    };
    expect(rows(1.78)).toEqual([5, 4]);
    expect(rows(0.5)).toEqual([3, 3, 3]);
  });

  it('어느 화면 비율에서도 어느 각도로 돌려도, 이름표까지 모두 들어온다', () => {
    for (const aspect of ASPECTS) {
      const view = cameraView(aspect);
      const halfH = Math.tan(view.fovY / 2) * view.position[2];
      expect(halfH).toBeCloseTo(layoutFor(aspect).halfHeight);
      for (const [x, y] of layoutFor(aspect).centers) {
        expect(Math.abs(x) + BODY_RADIUS).toBeLessThan(halfH * aspect);
        expect(y + BODY_RADIUS).toBeLessThan(halfH);
        expect(y - LABEL_DROP - LABEL_SIZE.height / 2).toBeGreaterThan(-halfH);
      }
    }
  });

  it('이름 글자는 휴대폰에서도 12픽셀은 되고, 옆 이름표와 닿지 않는다', () => {
    for (const [width, height] of [[360, 740], [390, 844], [844, 390], [1920, 1080]]) {
      const unit = perUnit(width, height);
      const scale = labelScale(unit);
      expect(scale * LABEL_SIZE.height * LABEL_TEXT * unit).toBeGreaterThan(12);
      expect(scale * LABEL_SIZE.width).toBeLessThanOrEqual(SPACING.x + 1e-9);
    }
  });

  it('이름표 그림의 줄은 겹치지 않고 그림 전체를 덮는다', () => {
    const rows = MATERIAL_STYLES.map((_, i) => labelRowV(i));
    expect(rows[0][1]).toBe(1);
    expect(rows[rows.length - 1][0]).toBeCloseTo(0);
    for (let i = 1; i < rows.length; i++) expect(rows[i][1]).toBeCloseTo(rows[i - 1][0]);
  });

  it('Cathode 겉면은 좁은 폰 화면에서도 화소 칸 반 대각선보다 넓게 몸 밖으로 나온다', () => {
    // 윤곽이 가운데에서 가장 가까운 곳(반지름 0.7 안팎)이 가장 좁다
    expect((CATHODE_SHELL - 1) * 0.7 * perUnit(320, 700)).toBeGreaterThan((CATHODE_PIXEL * Math.SQRT2) / 2);
  });
});
