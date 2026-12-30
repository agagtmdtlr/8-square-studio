import { describe, expect, it } from 'vitest';
import { PLANTS } from './layout';
import { LEAF_LOOKS, LOOKS, POT_LOOK } from './winterLook';
import { chairParts, deskParts, lampPostParts, manParts, vanParts, walkerParts } from './shapes/parts';
import { leafGeometry, plantGeometry, potGeometry } from './shapes/plants';
import { GLOW_MATERIAL, STREET_MATERIAL } from './graphics/gpu/streetMaterial';
import { WINTER_TUNING, TUNED } from './tuning';
import { startCamera } from './index';

describe('겨울 유리 방', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(WINTER_TUNING.problems).toEqual([]);
    expect(TUNED.snow.count).toBeGreaterThan(0);
  });

  it('재질 값 이름이 겹치지 않는다', () => {
    for (const type of [STREET_MATERIAL, GLOW_MATERIAL]) {
      const names = type.params!.map((p) => p.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('모든 조각의 재질이 재질 표에 있다', () => {
    const parts = [...manParts(), ...chairParts(), ...deskParts(0.74), ...lampPostParts(4, 1), ...walkerParts(1.7), ...vanParts()];
    for (const part of parts) expect(LOOKS[part.material], `${part.name}: ${part.material}`).toBeDefined();
    for (const name of [...LEAF_LOOKS, ...Object.values(POT_LOOK)]) expect(LOOKS[name]).toBeDefined();
  });

  it('남자는 캡슐·타원체로만 지어 각진 조각이 없다 (사용자 의견: 곡면)', () => {
    for (const part of manParts()) expect(part.geometry.label, part.name).not.toMatch(/box/i);
  });

  it('식물과 화분 지오메트리가 만들어지고 씨앗이 같으면 같다', () => {
    for (const spot of PLANTS) {
      const a = plantGeometry(spot, 0.5);
      expect(a.vertexCount).toBeGreaterThan(0);
      expect(plantGeometry(spot, 0.5).vertexCount).toBe(a.vertexCount);
      expect(potGeometry(spot.pot, spot.potStyle).vertexCount).toBeGreaterThan(0);
    }
    expect(leafGeometry(0.3, 0.15, 0.4).vertexCount).toBeGreaterThan(0);
  });

  it('시작 카메라는 모서리 쪽을 비스듬히 내려다본다', () => {
    const camera = startCamera();
    expect(camera.pitch).toBeLessThan(0);
    expect(camera.yaw).toBeLessThan(0);
  });
});
