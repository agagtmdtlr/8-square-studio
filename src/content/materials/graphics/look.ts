import type { MaterialStyleId } from '../styles';

// 샘플 장식 값 (docs/content/materials.md)

export type Rgb = readonly [number, number, number];

/** 눈 색 (sRGB). 빛나는 재질은 밝게, 빛을 받는 재질은 눌린 자국처럼 어둡게 */
export const EYES: Record<MaterialStyleId, Rgb> = {
  frosted: [0.9, 0.97, 1],
  quicksand: [1, 0.95, 0.85],
  cathode: [0.9, 1, 0.78],
  titanium: [0.13, 0.13, 0.15],
  clay: [0.46, 0.45, 0.44],
  aurora: [0.6, 0.82, 1],
  sunset: [1, 1, 0.94],
  jelly: [1, 1, 1],
  toon: [0.32, 0.13, 0.62],
};
