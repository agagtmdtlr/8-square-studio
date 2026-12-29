import { describe, expect, it } from 'vitest';
import { dot, length, sub } from '../../lib/math/math';
import { MAX_PANEL_LIGHTS } from '../../lib/scene';
import { SUBJECT_GUESS } from './layout';
import { contrastOf, LAMPS, lampColor, lampPanel, LIGHT_MODES, LightDesk, mixLights, type ModeName } from './lighting';
import { tunedLight } from './tuning';

const eye = SUBJECT_GUESS.eye;
const setting = (key: ModeName) => LIGHT_MODES.find((m) => m.key === key)!.setting;

describe('인터뷰 스튜디오 조명', () => {
  it('등은 판 광원 수를 넘지 않고, 저장된 값이 모드의 처음 값과 같은 꼴이다', () => {
    expect(LAMPS.length).toBeLessThanOrEqual(MAX_PANEL_LIGHTS);
    for (const { key } of LIGHT_MODES) {
      const tuned = tunedLight(key);
      expect(Object.keys(tuned.lamps)).toEqual([...LAMPS]);
      for (const name of LAMPS) expect(Object.values(tuned.lamps[name]).every(Number.isFinite), `${key} ${name}`).toBe(true);
    }
  });

  it('화이트 밸런스와 같은 색온도는 흰색이고, 낮으면 붉고 높으면 푸르다. 밝기는 늘 같다', () => {
    for (const v of lampColor(4600, 4600)) expect(v).toBeCloseTo(1, 6);
    const [warm, cool] = [lampColor(2800, 4600), lampColor(7500, 4600)];
    expect(warm[0]).toBeGreaterThan(warm[2] * 2);
    expect(cool[2]).toBeGreaterThan(cool[0]);
    for (const c of [warm, cool]) expect(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]).toBeCloseTo(1, 6);
  });

  it('등을 옮기거나 키워도 얼굴에 닿는 밝기는 그대로이고, 등은 얼굴을 겨눈다', () => {
    const key = setting('classic').lamps.key;
    for (const change of [{}, { distance: 3.5 }, { size: 0.2 }, { height: 2.8, angle: 60 }]) {
      const panel = lampPanel('key', { ...key, ...change }, eye, key.kelvin);
      const to = sub(eye, panel.position);
      expect(panel.color[1] / (length(to) ** 2 + panel.size! ** 2)).toBeCloseTo(key.power, 6);
      expect(dot(to, panel.normal)).toBeCloseTo(length(to), 6);
    }
  });

  it('명암은 밝은 종이가 가장 약하고 기본 삼점, 렘브란트 순으로 세다. 실루엣은 얼굴을 비추지 않는다', () => {
    const [bright, classic, rembrandt] = (['bright', 'classic', 'rembrandt'] as const).map((k) => contrastOf(setting(k)));
    expect(bright).toBeGreaterThan(1);
    expect(classic).toBeGreaterThan(bright);
    expect(rembrandt).toBeGreaterThan(classic * 2);
    expect(contrastOf(setting('silhouette'))).toBe(0);
  });

  it('섞기의 두 끝은 두 모드 그대로다', () => {
    const [a, b] = [setting('classic'), setting('evening')];
    expect(mixLights(a, b, 0).lamps.key.kelvin).toBeCloseTo(a.lamps.key.kelvin, 6);
    expect(mixLights(a, b, 1).lamps.key.kelvin).toBeCloseTo(b.lamps.key.kelvin, 6);
    expect(mixLights(a, b, 1).lamps.rim).toMatchObject({ angle: b.lamps.rim.angle, power: b.lamps.rim.power });
  });

  it('모드를 바꾸면 서서히 옮겨 가고, 움직임 줄이기에서는 바로 바뀐다. 끝에서 처음으로 돈다', () => {
    const desk = new LightDesk(setting);
    desk.next(-1);
    expect(desk.mode.key).toBe('silhouette');
    desk.next();
    desk.next();
    desk.update(0.05, 1.2, false);
    const key = desk.now.lamps.key.power;
    expect(key).toBeLessThan(setting('classic').lamps.key.power);
    expect(key).toBeGreaterThan(setting('bright').lamps.key.power);
    desk.update(0, 1.2, true);
    expect(desk.now).toEqual(setting('bright'));
  });
});
