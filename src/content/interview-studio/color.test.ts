import { describe, expect, it } from 'vitest';
import { colored, GELS, gelTint, MOODS, PAPER_TITLES, PAPERS, Palette } from './color';
import { LAMPS, LIGHT_MODES, mixLights } from './lighting';
import { TUNED, tunedGel, tunedLight } from './tuning';
import { colorText } from './viewfinder';

const spread = (c: readonly number[]) => Math.max(...c) / Math.min(...c);

describe('인터뷰 스튜디오 색 무드', () => {
  it('젤을 고르지 않으면 조명 모드 일곱이 그대로다', () => {
    for (const { key } of LIGHT_MODES) {
      const setting = tunedLight(key);
      expect(colored(setting, null)).toBe(setting);
      expect(mixLights(setting, setting, 0.5)).not.toHaveProperty('tint');
    }
    expect(new Palette().plain).toBe(true);
    expect(colorText(new Palette())).toBe('');
  });

  it('종이와 젤마다 이름과 저장된 색이 있고, 무드의 종이와 젤이 모두 있다', () => {
    for (const paper of PAPERS) {
      expect(PAPER_TITLES[paper]).toBeTruthy();
      expect(TUNED.room[paper]).toHaveLength(3);
    }
    for (const { key } of GELS) for (const color of Object.values(tunedGel(key))) expect(color).toHaveLength(3);
    const palette = new Palette();
    MOODS.forEach((mood, i) => {
      palette.setMood(i);
      expect(palette.mood, mood.title).toBe(i);
      expect(colorText(palette)).toContain(mood.title);
    });
  });

  it('얼굴을 비추는 빛은 그늘·가장자리·배경보다 옅게 물든다', () => {
    for (const { key } of GELS) {
      const { face, ...rest } = tunedGel(key);
      const strongest = Math.max(...Object.values(rest).map((c) => spread(gelTint(c))));
      expect(spread(gelTint(face)), key).toBeLessThan(2.2);
      expect(strongest, key).toBeGreaterThan(spread(gelTint(face)));
    }
  });

  it('젤을 끼워도 등의 자리와 앞에서 비추는 밝기는 모드 그대로이고, 꺼 둔 뒷빛과 배경등은 켜진다', () => {
    const setting = tunedLight('overhead');
    const dressed = colored(setting, tunedGel('blue'));
    for (const name of LAMPS) for (const key of ['angle', 'height', 'distance', 'size'] as const) expect(dressed.lamps[name][key]).toBe(setting.lamps[name][key]);
    expect(dressed.lamps.key).toEqual(setting.lamps.key);
    expect(dressed.lamps.fill).toEqual(setting.lamps.fill);
    expect(dressed.ambient).toBe(setting.ambient);
    expect(setting.lamps.rim.power).toBe(0);
    expect(dressed.lamps.rim.power).toBeGreaterThan(0);
    expect(dressed.lamps.back.power).toBeGreaterThan(0);
  });

  it('무드와 젤은 한 바퀴 돌면 처음 색으로 온다. 종이만 바꾸면 무드에서 벗어난다', () => {
    const palette = new Palette();
    for (let i = 0; i <= MOODS.length; i++) palette.nextMood();
    expect(palette.plain).toBe(true);
    palette.nextMood(-1);
    expect(palette.mood).toBe(MOODS.length - 1);
    palette.nextPaper();
    expect(palette.mood).toBe(-1);
    expect(colorText(palette)).toMatch(/^색: 배경 .+, 빛 .+/);
    palette.setMood(-1);
    for (let i = 0; i <= GELS.length; i++) palette.nextGel();
    expect(palette.plain).toBe(true);
  });
});
