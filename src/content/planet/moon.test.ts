import { describe, expect, it } from 'vitest';
import { normalize, type Vec3 } from '../../lib/math/math';
import { CLOUD_LIMIT } from './clouds';
import { moonAt, moonInFace, moonInFront, moonSurface } from './moon';
import { TUNED } from './tuning';

const rules = TUNED.moon;
const at = moonAt(rules);

describe('행성 옆에 매단 달', () => {
  it('구름 띠와 부딪치지 않는다', () => {
    expect(Math.hypot(...at) - rules.size).toBeGreaterThan(CLOUD_LIMIT);
  });

  it('실을 묶는 꼭대기에는 분화구가 없고, 다른 데는 있다', () => {
    expect(moonSurface([0, 1, 0]).radius).toBeCloseTo(1, 1);
    let low = 1;
    for (let i = 0; i < 2000; i++) {
      const y = 1 - (2 * (i + 0.5)) / 2000;
      const a = i * 2.39996;
      const s = Math.sqrt(1 - y * y);
      low = Math.min(low, moonSurface([Math.cos(a) * s, y, Math.sin(a) * s]).radius);
    }
    expect(low).toBeLessThan(0.95);
  });

  it('달에 가린 땅은 누를 수 없다', () => {
    const eye: Vec3 = [at[0] * 3, at[1] * 3, at[2] * 3];
    const toMoon = normalize([-eye[0], -eye[1], -eye[2]]) as Vec3;
    expect(moonInFront(eye, toMoon, rules, 100)).toBe(true);
    expect(moonInFront(eye, toMoon, rules, 0.5)).toBe(false);
    expect(moonInFront(eye, [-toMoon[0], -toMoon[1], -toMoon[2]], rules, 100)).toBe(false);
  });

  it('카메라가 달이나 그 실에 붙을 때만 감춘다', () => {
    expect(moonInFace([at[0] + 0.3, at[1], at[2]], rules)).toBe(true);
    expect(moonInFace([at[0], at[1] + 3, at[2]], rules)).toBe(true);
    expect(moonInFace([2.3, 2.26, 4.08], rules)).toBe(false);
  });
});
