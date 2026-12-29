import { describe, expect, it } from 'vitest';
import { COMBOS, comboOf, nextCombo } from './combos';
import { cutArea } from './cuts';
import { LIGHT_MODES } from './lighting';
import { SETS } from './sets';
import { FRAME_ASPECT, SHOTS } from './shots';

describe('인터뷰 스튜디오 조합과 견주기', () => {
  it('조합 여섯은 서로 다르고, 배경 다섯을 모두 한 번은 쓴다', () => {
    expect(COMBOS).toHaveLength(6);
    for (const { set, light, camera } of COMBOS) expect([SETS[set], LIGHT_MODES[light], SHOTS[camera]].every(Boolean)).toBe(true);
    expect(new Set(COMBOS.map((c) => `${c.set} ${c.light} ${c.camera}`)).size).toBe(6);
    expect(new Set(COMBOS.map((c) => c.set)).size).toBe(SETS.length);
  });

  it('고른 것이 꼭 맞을 때만 조합으로 알아보고, 색을 입히면 벗어난다', () => {
    COMBOS.forEach((c, i) => {
      expect(comboOf(c, true)).toBe(i);
      expect(comboOf(c, false)).toBe(-1);
      expect(comboOf({ ...c, camera: -1 }, true)).toBe(-1);
    });
  });

  it('조합을 차례로 돌고, 벗어나 있으면 처음 것부터 (거꾸로면 끝 것부터)', () => {
    expect([nextCombo(-1), nextCombo(0), nextCombo(5), nextCombo(-1, -1), nextCombo(0, -1)]).toEqual([0, 1, 0, 5, 5]);
  });

  it('컷은 화면 비율이 어떻든 가운데 16:9 틀만 담는다', () => {
    for (const [w, h] of [[1920, 1080], [2560, 1080], [800, 1200], [1366, 768]]) {
      const a = cutArea(w, h);
      expect(a.width / a.height).toBeCloseTo(FRAME_ASPECT, 1);
      expect(Math.abs(a.x * 2 + a.width - w)).toBeLessThanOrEqual(1);
      expect(Math.abs(a.y * 2 + a.height - h)).toBeLessThanOrEqual(1);
      expect(a.width === w || a.height === h).toBe(true);
    }
  });
});
