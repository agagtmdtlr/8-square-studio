import type { Vec3 } from '../../lib/math/math';

/** 재질 한 벌: 색은 `#rrggbb`(sRGB), 나머지는 PBR 재질 값 */
export interface Look {
  readonly color: string;
  readonly roughness?: number;
  readonly metallic?: number;
  /** 스스로 내는 빛 (선형) */
  readonly emissive?: Vec3;
  readonly opacity?: number;
  /** 얇은 판이라 뒷면도 그린다 */
  readonly double?: boolean;
}

/** 이름으로 고르는 재질 표 (모양 조각 `Part.material`이 이 이름을 가리킨다). 어두운 밤 방에 맞춰 낮은 값에서 시작한다 */
export const LOOKS: Readonly<Record<string, Look>> = {
  // 남자
  hoodie: { color: '#15171d', roughness: 0.92 },
  trousers: { color: '#101216', roughness: 0.9 },
  shoe: { color: '#0b0b0d', roughness: 0.6 },
  skin: { color: '#8a6350', roughness: 0.7 },
  hair: { color: '#050506', roughness: 0.65 },
  // 가구와 소품
  wood: { color: '#3a2316', roughness: 0.65 },
  redCloth: { color: '#6f1a12', roughness: 0.85 },
  paper: { color: '#b9b3a2', roughness: 0.9 },
  bookCover: { color: '#2d3b4a', roughness: 0.8 },
  laptopBody: { color: '#6d7078', roughness: 0.35, metallic: 0.8 },
  screen: { color: '#0a0c10', roughness: 0.2, emissive: [0.62, 0.74, 0.95] },
  glassBottle: { color: '#3b5a52', roughness: 0.08, opacity: 0.55 },
  darkBottle: { color: '#1a1410', roughness: 0.1 },
  cup: { color: '#cfc7b8', roughness: 0.4 },
  // 방
  floor: { color: '#0a0b0f', roughness: 0.42, double: true },
  ceiling: { color: '#020203', roughness: 0.95, double: true },
  frame: { color: '#050506', roughness: 0.5, metallic: 0.6 },
  glass: { color: '#a9c2d6', roughness: 0.03, opacity: 0.045, double: true },
  fixture: { color: '#201c18', roughness: 0.5, emissive: [0.9, 0.62, 0.32] },
  soil: { color: '#120c08', roughness: 1 },
  potClay: { color: '#7a3d22', roughness: 0.8 },
  potStone: { color: '#5d6068', roughness: 0.9 },
  potDark: { color: '#15181b', roughness: 0.7 },
  // 잎 (화분마다 조금씩 다른 초록)
  leafA: { color: '#2c6b30', roughness: 0.55, double: true },
  leafB: { color: '#3d8f3f', roughness: 0.5, double: true },
  leafC: { color: '#215c29', roughness: 0.6, double: true },
  leafD: { color: '#5aa23f', roughness: 0.5, double: true },
  // 바깥
  shade: { color: '#000000', roughness: 1, opacity: 0.75 },
  steel: { color: '#1b1d22', roughness: 0.5, metallic: 0.7 },
  lampLight: { color: '#2a2218', roughness: 0.4, emissive: [3.2, 1.9, 0.8] },
  coat: { color: '#1a1a22', roughness: 0.9 },
  vanPaint: { color: '#c8160a', roughness: 0.35, metallic: 0.1, emissive: [0.16, 0.012, 0.006] },
  vanGlass: { color: '#080a10', roughness: 0.05, metallic: 0.2 },
  tyre: { color: '#08080a', roughness: 0.9 },
  headLight: { color: '#e6e0c8', roughness: 0.2, emissive: [2.4, 2.2, 1.6] },
  tailLight: { color: '#a01010', roughness: 0.3, emissive: [3.2, 0.12, 0.08] },
};

/** 화분 모양별 재질 */
export const POT_LOOK = { clay: 'potClay', stone: 'potStone', dark: 'potDark' } as const;
/** 식물 하나가 쓰는 잎 재질을 씨앗으로 고른다 */
export const LEAF_LOOKS = ['leafA', 'leafB', 'leafC', 'leafD'] as const;
