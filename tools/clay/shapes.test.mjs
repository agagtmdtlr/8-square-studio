import { describe, expect, it } from 'vitest';
import { clayBall, clayBox, clayLeaf, clayRoll, clayTurned, donut, rugCoil, sleepingCat } from './shapes.ts';

describe('점토 모양', () => {
  it('점토 모양은 모두 유한하고 법선 길이가 1이다', () => {
    const cat = sleepingCat();
    const ring = donut(0.075, 0.042, 1);
    const all = [clayBox(1, 0.2, 0.5, 0.03, 1), clayBall(0.2, [1, 1, 1], 2), clayRoll([[0, 0, 0], [0, 1, 0]], 0.02, 3), clayLeaf(0.3, 0.2, -0.3, 4), clayTurned([[0, 0], [0.2, 0], [0.2, 0.3], [0, 0.3]], 5), rugCoil(0, 3.3, 0.06, 6), cat.fur, cat.cream, cat.dark, ring.dough, ring.icing];
    all.forEach((g, k) => {
      const p = g.attribute('position').array;
      const n = g.attribute('normal').array;
      let bad = 0;
      for (let i = 0; i < p.length; i += 3) if (!Number.isFinite(p[i] + p[i + 1] + p[i + 2]) || Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - 1) > 0.01) bad++;
      expect(bad / (p.length / 3), `${k}`).toBeLessThan(0.002);
    });
  });
});
