import { describe, expect, it } from 'vitest';
import { surfaceDirection, surfaceLatLon } from '../../lib/editable';
import { BoatFleet } from './boats';
import { cloudBand } from './clouds';
import { CLOUDS_OVER_HAND, FINGER_SPOTS, fitFov, lookHeight, underFinger } from './hand';
import spec from './hand.json';
import { savedTerrain } from './objects/terrain';
import { LAYOUT } from './placement';
import { TUNED } from './tuning';

describe('행성을 집은 점토 손', () => {
  it('손가락은 저장된 땅 높이에 닿는다 (지형을 바꾸면 hand.json의 ground도 맞춘다)', () => {
    const field = savedTerrain();
    Object.entries(spec.fingers).forEach(([name, finger], i) => {
      const ground = Math.max(TUNED.sea.level, field.heightAt(FINGER_SPOTS[i].direction));
      expect(Math.abs(ground - finger.ground), name).toBeLessThan(0.05);
    });
  });

  it('손으로 놓은 소품을 누르지 않는다', () => {
    for (const { id, spot } of LAYOUT.objects) expect(underFinger(surfaceDirection(spot[0], spot[1])), id).toBe(false);
  });

  it('구름은 손가락 끝보다 위에서만 돈다', () => {
    const clouds = cloudBand(TUNED.clouds, CLOUDS_OVER_HAND);
    expect(clouds).toHaveLength(TUNED.clouds.count);
    const top = Math.max(...FINGER_SPOTS.map(({ direction }) => surfaceLatLon(direction)[0]));
    for (const { latitude } of clouds) expect(latitude).toBeGreaterThan(top + 10);
  });

  it('배는 손가락 밑으로 들어가지 않는다', () => {
    const fleet = new BoatFleet(savedTerrain(), underFinger);
    fleet.launch(TUNED.boats, TUNED.sea.level);
    expect(fleet.boats.length).toBeGreaterThan(0);
    for (let i = 0; i < 600; i++) {
      fleet.step(0.1, TUNED.boats, TUNED.sea.level);
      for (const boat of fleet.boats) expect(underFinger(boat.direction)).toBe(false);
    }
  });

  it('다가가면 행성 가운데를 보고, 물러나면 손까지 담는다', () => {
    expect(lookHeight(1.8)).toBeCloseTo(0);
    expect(lookHeight(10)).toBeLessThan(-0.4);
  });

  it('세로 화면에서만 시야각을 넓힌다', () => {
    expect(fitFov(30, 1.6)).toBe(30);
    expect(fitFov(30, 0.5)).toBeGreaterThan(50);
  });
});
