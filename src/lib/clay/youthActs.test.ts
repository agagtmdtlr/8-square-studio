import { describe, expect, it } from 'vitest';
import { createYouthActs, YOUTH_ACTS } from './youthActs';

describe('커피 마시는 청년의 동작 차례', () => {
  it('쉬는 동작을 정한 수만큼 되풀이하면 저절로 한 모금 마시고 다시 쉰다', () => {
    const acts = createYouthActs(8, 6);
    const seen: string[] = [];
    for (let i = 0; i < 24 * 60; i++) {
      const { act } = acts.step(1 / 24);
      if (seen[seen.length - 1] !== act) seen.push(act);
    }
    expect(seen.slice(0, 4)).toEqual(['idle', 'sip', 'idle', 'sip']);
    const first = createYouthActs(8, 6);
    expect(first.step(8 * YOUTH_ACTS.rests - 8.1).act).toBe('idle');
  });

  it('누르면 쉬던 자리에서 바로 갈아타고, 마시는 동안에는 다시 시작하지 않는다', () => {
    const acts = createYouthActs(8, 6);
    acts.step(3);
    expect(acts.sip()).toBe(true);
    const early = acts.step(0.1);
    expect(early).toMatchObject({ act: 'sip', from: 3 });
    expect(early.weight).toBeGreaterThan(0);
    expect(early.weight).toBeLessThan(0.5);
    expect(acts.sip()).toBe(false);
    expect(acts.step(YOUTH_ACTS.blend)).toMatchObject({ act: 'sip', from: null, weight: 1 });
    expect(acts.step(6)).toMatchObject({ act: 'idle' });
  });
});
