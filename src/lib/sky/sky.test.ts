import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../math/math';
import { Atmosphere, fillSky } from '.';
import { HEIGHT, WIDTH } from './skyTable';

const at = (degrees: number): Vec3 => [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180), 0];
const daylight = (degrees: number) => fillSky(new Atmosphere(), at(degrees), new Float32Array(WIDTH * HEIGHT * 4));

describe('대기산란 하늘', () => {
  const noon = daylight(76);
  const evening = daylight(4);

  it('한낮의 해는 거의 희고, 낮은 해는 어둡고 붉다', () => {
    expect(noon.sun[2] / noon.sun[0]).toBeGreaterThan(0.7);
    expect(evening.sun[2] / evening.sun[0]).toBeLessThan(0.25);
    expect(evening.sun[0]).toBeLessThan(noon.sun[0] * 0.8);
  });

  it('한낮의 하늘빛은 푸르고, 위를 향한 면에서 햇빛의 5~25%다', () => {
    expect(noon.sky[2]).toBeGreaterThan(noon.sky[0] * 1.5);
    const ratio = noon.sky[1] / noon.sun[1];
    expect(ratio).toBeGreaterThan(0.05);
    expect(ratio).toBeLessThan(0.25);
  });

  it('해가 지면 하늘도 어두워진다', () => {
    expect(evening.sky[1]).toBeLessThan(noon.sky[1] * 0.5);
    expect(daylight(-4).sun[0]).toBeLessThan(1e-3);
  });
});
