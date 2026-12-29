import { describe, expect, it } from 'vitest';
import { cushionHit } from './cushion';
import { JellySpring, pickRay, squashMatrix, SQUISH_LIMIT } from './jelly';
import { cameraView, layoutFor, SPACING } from './styles';

describe('젤리 누르기', () => {
  it('누르면 눌렸다가 되튀어 늘어나고, 얼마 뒤 제자리로 선다', () => {
    const spring = new JellySpring();
    spring.press([0, 0, 1]);
    let peak = 0;
    let trough = 0;
    for (let i = 0; i < 60; i++) {
      spring.advance(1 / 60);
      peak = Math.max(peak, spring.amount);
      trough = Math.min(trough, spring.amount);
    }
    expect(peak).toBeGreaterThan(0.2);
    expect(peak).toBeLessThanOrEqual(SQUISH_LIMIT.max);
    expect(trough).toBeLessThan(-0.05);
    expect(trough).toBeGreaterThanOrEqual(SQUISH_LIMIT.min);
    for (let i = 0; i < 240; i++) spring.advance(1 / 60);
    expect(Math.abs(spring.amount)).toBeLessThan(0.01);
    expect(spring.axis).toEqual([0, 0, 1]);
  });

  it('긴 프레임 하나도 한도까지만 풀어 튀지 않는다', () => {
    const spring = new JellySpring();
    spring.press([1, 0, 0]);
    spring.advance(5);
    expect(spring.amount).toBeLessThanOrEqual(SQUISH_LIMIT.max);
    expect(spring.amount).toBeGreaterThan(0);
  });

  it('눌림 행렬은 축 방향을 줄이고 옆을 늘린다', () => {
    const m = squashMatrix([0, 1, 0], 0.4);
    expect(m[4]).toBeCloseTo(0.6);
    expect(m[0]).toBeCloseTo(1.2);
    expect(m[8]).toBeCloseTo(1.2);
    expect(squashMatrix([0, 0, 1], 0)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it('화면의 샘플 가운데를 누르면 그 샘플 몸의 앞면에 닿고, 빈 곳은 닿지 않는다', () => {
    const aspect = 1.6;
    const view = cameraView(aspect);
    const { centers } = layoutFor(aspect);
    const hit = (index: number, dx: number, dy: number) => {
      const [x, y, z] = centers[index];
      const depth = view.position[2] - z;
      const half = Math.tan(view.fovY / 2) * depth;
      const ray = pickRay(view, (x + dx) / (half * aspect), (y + dy) / half, aspect);
      return cushionHit([view.position[0] - x, view.position[1] - y, depth], ray);
    };
    for (let i = 0; i < centers.length; i++) {
      const at = hit(i, 0, 0);
      expect(at).not.toBeNull();
      expect(at![2]).toBeGreaterThan(0.3);
      expect(Math.abs(at![0])).toBeLessThan(0.08);
    }
    expect(hit(0, SPACING.x / 2, 0)).toBeNull();
  });
});
