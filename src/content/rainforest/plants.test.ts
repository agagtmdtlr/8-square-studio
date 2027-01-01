import { describe, expect, it } from 'vitest';
import { buildForest, FOREST_LEFT, hull, Occluders, plantForest, VIEWPOINTS } from './objects/plants';

describe('우림 배치', () => {
  const plants = plantForest();

  it('낮은 덤불부터 가장 높은 층까지 키가 다른 층이 모두 있다', () => {
    const mean = (tier: number) => {
      const list = plants.fill.filter((p) => p.tier === tier);
      expect(list.length).toBeGreaterThan(10);
      return list.reduce((sum, p) => sum + p.h, 0) / list.length;
    };
    for (let tier = 1; tier <= 6; tier++) expect(mean(tier)).toBeGreaterThan(mean(tier - 1) * 1.15);
  });

  it('윤곽 아래에는 하늘이 비치는 빈틈이 거의 없다', () => {
    const occluders = new Occluders([...plants.giants, ...plants.fill]);
    const [vx, vy, vz] = VIEWPOINTS[1];
    let rays = 0, open = 0;
    for (let x = FOREST_LEFT + 4; x < 60; x += 0.8) {
      for (let y = 1; y < hull(x) * 0.9; y += 0.8) {
        // 맨 뒤 층의 자리(z = -61)에서 시점으로 거꾸로 본다
        const l = Math.hypot(vx - x, vy - y, vz + 72);
        rays++;
        if (!occluders.blocked(x, y, -72, (vx - x) / l, (vy - y) / l, (vz + 72) / l, null, 1)) open++;
      }
    }
    expect(open / rays).toBeLessThan(0.02);
  });

  it('같은 시드면 같은 숲이고, 카드 수가 한도 안이다', () => {
    const a = buildForest();
    expect(a.cardCount).toBeGreaterThan(8000);
    expect(a.cardCount).toBeLessThan(95000);
    expect(a.cards.every(Number.isFinite)).toBe(true);
    expect(Array.from(buildForest().cards.slice(0, 60))).toEqual(Array.from(a.cards.slice(0, 60)));
    // 숲을 두 번 짓는다. 다른 테스트와 함께 돌면 기본 5초를 넘긴다
  }, 30_000);
});
