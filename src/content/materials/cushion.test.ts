import { describe, expect, it } from 'vitest';
import { BODY_BOTTOM, BODY_RADIUS, BODY_TOP, CUSHION, cushionDistance, cushionEdge, cushionGeometry, cushionHeight, cushionHit, cushionOutline, EYE, eyeDent } from './cushion';

describe('뭉게 쿠션', () => {
  const geometry = cushionGeometry();
  const position = geometry.attribute('position');
  const normal = geometry.attribute('normal');
  const uv = geometry.attribute('uv');
  const vertex = (i: number): [number, number, number] => [position.get(i, 0), position.get(i, 1), position.get(i, 2)];

  it('삼각형이 1만 4천 개를 넘지 않는다', () => {
    expect(geometry.index!.length / 3).toBeLessThan(14_000);
  });

  it('감싸는 구와 위아래 끝 안에 든다', () => {
    let top = -9;
    let bottom = 9;
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = vertex(i);
      expect(Math.hypot(x, y, z)).toBeLessThan(BODY_RADIUS);
      top = Math.max(top, y);
      bottom = Math.min(bottom, y);
    }
    expect(top).toBeLessThanOrEqual(BODY_TOP);
    expect(top).toBeGreaterThan(BODY_TOP - 0.05);
    expect(bottom).toBeGreaterThanOrEqual(BODY_BOTTOM);
    expect(bottom).toBeLessThan(BODY_BOTTOM + 0.05);
  });

  it('법선은 단위 길이고 삼각형은 모두 바깥을 본다', () => {
    const index = geometry.index!;
    for (let i = 0; i < normal.count; i++) expect(Math.hypot(normal.get(i, 0), normal.get(i, 1), normal.get(i, 2))).toBeCloseTo(1, 4);
    let wrong = 0;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [vertex(index[i]), vertex(index[i + 1]), vertex(index[i + 2])];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const facing = [0, 1, 2].reduce((sum, k) => sum + face[k] * (normal.get(index[i], k) + normal.get(index[i + 1], k) + normal.get(index[i + 2], k)), 0);
      if (facing < 0) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it('가운데는 도톰하고 가장자리는 얇다. uv에 가장자리 정도와 두께가 담긴다', () => {
    expect(cushionHeight(0, 0)).toBeGreaterThan(0.4);
    expect(cushionEdge(0, 0)).toBe(1);
    expect(cushionEdge(-1.2, 0)).toBe(0);
    for (let i = 0; i < uv.count; i++) for (const k of [0, 1]) expect(uv.get(i, k)).toBeGreaterThanOrEqual(0), expect(uv.get(i, k)).toBeLessThanOrEqual(1);
  });

  it('눈 자리만 눌려 있다', () => {
    expect(eyeDent(EYE.x, EYE.y)).toBeCloseTo(EYE.depth);
    expect(eyeDent(-EYE.x, EYE.y)).toBeCloseTo(EYE.depth);
    expect(eyeDent(0, 0.3)).toBe(0);
  });

  it('꼭짓점 색에 골의 그늘이 담긴다: 볼록한 곳은 밝고 눈 자국과 이음선 안쪽은 어둡다', () => {
    const color = geometry.attribute('color');
    const nearest = (x: number, y: number) => {
      let best = 0;
      let distance = 9;
      for (let i = 0; i < position.count; i++) {
        const [px, py, pz] = vertex(i);
        const d = Math.hypot(px - x, py - y);
        if (pz > 0 && d < distance) [best, distance] = [i, d];
      }
      return color.get(best, 0);
    };
    for (let i = 0; i < color.count; i++) expect(color.get(i, 0)).toBeGreaterThanOrEqual(0), expect(color.get(i, 0)).toBeLessThanOrEqual(1);
    expect(nearest(0, 0.2)).toBeGreaterThan(0.9);
    expect(nearest(EYE.x, EYE.y)).toBeLessThan(0.75);
  });

  it('거리장의 0은 메시 겉과 맞는다 (눈 자국 빼고)', () => {
    for (let i = 0; i < position.count; i += 7) {
      const p = vertex(i);
      if (eyeDent(p[0], p[1]) > 0) continue;
      expect(Math.abs(cushionDistance(p))).toBeLessThan(0.03);
    }
  });

  it('광선은 앞면·옆면에 닿고, 밖을 지나는 광선은 닿지 않는다', () => {
    expect(cushionHit([0, 0, 5], [0, 0, -1])![2]).toBeCloseTo(cushionHeight(0, 0), 1);
    const side = cushionHit([5, -0.2, 0], [-1, 0, 0])!;
    expect(cushionOutline(side[0], side[1])).toBeCloseTo(CUSHION.lipOut, 1);
    expect(cushionHit([0, 1.3, 5], [0, 0, -1])).toBeNull();
    expect(cushionHit([-0.75, 0.6, 5], [0, 0, -1])).toBeNull();
  });
});
