import type { MaterialStyleId } from '../styles';

// 샘플 장식 값 (docs/content/materials.md)

export type Rgb = readonly [number, number, number];

/** 눈 색 (sRGB, 점토만 선형 바탕색). 빛나는 재질은 밝게, 빛을 받는 재질은 눌린 자국처럼 어둡게 */
export const EYES: Record<MaterialStyleId, Rgb> = {
  frosted: [0.9, 0.97, 1],
  quicksand: [1, 0.95, 0.85],
  cathode: [0.97, 1, 0.9],
  titanium: [0.13, 0.13, 0.15],
  clay: [0.09, 0.085, 0.08],
  aurora: [0.6, 0.82, 1],
  sunset: [1, 1, 0.94],
  jelly: [1, 1, 1],
  toon: [0.32, 0.13, 0.62],
};

/** 만화 칠의 잉크 (sRGB): 외곽선과 이음선 띠 */
export const TOON_INK: Rgb = [0.36, 0.14, 0.72];
