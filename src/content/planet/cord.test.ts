import { describe, expect, it } from 'vitest';
import { BoatFleet } from './boats';
import { buildCord, cordPath, underCord } from './cord';
import { savedTerrain } from './objects/terrain';
import { TUNED } from './tuning';
import { fitFov } from './view';

const field = savedTerrain();
const groundAt = (direction: readonly [number, number, number]) => 1 + Math.max(TUNED.sea.level, field.heightAt([...direction]));

describe('행성을 매단 꼰 실', () => {
  it('매듭에서도 실이 저를 뚫지 않는다', () => {
    const r = TUNED.cord.thickness;
    const path = cordPath(1, r).filter(([, y]) => y < 2);
    let closest = Infinity;
    for (let i = 0; i < path.length; i++)
      for (let j = i + 12; j < path.length; j++) closest = Math.min(closest, Math.hypot(path[i][0] - path[j][0], path[i][1] - path[j][1], path[i][2] - path[j][2]));
    expect(closest).toBeGreaterThan(r * 1.6);
  });

  it('꼭짓점이 모두 수이고 법선은 단위 길이, 면은 바깥을 본다', () => {
    const { twist, fuzz } = buildCord(TUNED.cord, groundAt);
    for (const { position, normal, index } of [twist, fuzz]) {
      expect(position.every(Number.isFinite) && normal.every(Number.isFinite)).toBe(true);
      let outward = 0;
      for (let i = 0; i < index.length; i += 3) {
        const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
        const u = [0, 1, 2].map((k) => position[b + k] - position[a + k]);
        const v = [0, 1, 2].map((k) => position[c + k] - position[a + k]);
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        if (n[0] * normal[a] + n[1] * normal[a + 1] + n[2] * normal[a + 2] >= 0) outward++;
      }
      expect(outward / (index.length / 3)).toBeGreaterThan(0.95);
      for (let i = 0; i < normal.length; i += 300) expect(Math.hypot(normal[i], normal[i + 1], normal[i + 2])).toBeCloseTo(1, 4);
    }
  });

  it('세로 화면에서만 시야각을 넓힌다', () => {
    expect(fitFov(30, 1.6)).toBe(30);
    expect(fitFov(30, 0.5)).toBeGreaterThan(50);
  });

  it('보풀을 끄면 가닥만 남는다', () => {
    expect(buildCord({ ...TUNED.cord, fuzz: 0 }, groundAt).fuzz.index).toHaveLength(0);
  });

  it('배는 실이 묶인 자리로 들어가지 않는다', () => {
    const fleet = new BoatFleet(field, (at) => underCord(at));
    fleet.launch(TUNED.boats, TUNED.sea.level);
    expect(fleet.boats.length).toBeGreaterThan(0);
    for (let i = 0; i < 600; i++) {
      fleet.step(0.1, TUNED.boats, TUNED.sea.level);
      for (const boat of fleet.boats) expect(underCord(boat.direction)).toBe(false);
    }
  });
});
