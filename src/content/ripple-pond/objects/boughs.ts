/** 물가로 누운 나무의 뼈대 (docs/content/ripplePond.md "물가로 누운 나무"). 모형과 카메라가 함께 읽는다 */

type Spot = readonly [number, number, number];

export interface Bough {
  /** 밑에서 끝으로 지나가는 자리 (월드 미터) */
  readonly points: readonly Spot[];
  /** 밑과 끝의 반지름 */
  readonly thick: readonly [number, number];
  /** 결이 눕는 축: 이 가지가 뻗는 쪽 */
  readonly toward: 'x' | 'z';
}

export interface BoughSample {
  readonly at: Spot;
  readonly radius: number;
}

/** 첫 가지가 밑동부터 물 위까지 휘어 눕는 줄기고, 나머지는 거기서 갈라진다 */
export const BOUGHS = {
  left: [
    { points: [[-7.0, 0.2, -4.6], [-6.85, 0.85, -4.5], [-6.3, 1.65, -4.25], [-5.2, 2.4, -3.95], [-3.8, 2.95, -3.65], [-2.3, 3.15, -3.5], [-0.9, 2.95, -3.6]], thick: [0.36, 0.02], toward: 'x' },
    { points: [[-6.5, 1.4, -4.35], [-6.55, 2.3, -4.8], [-6.75, 3.3, -5.3], [-6.4, 4.4, -5.7]], thick: [0.21, 0.02], toward: 'z' },
    { points: [[-5.5, 2.22, -4.05], [-5.0, 3.0, -3.2], [-4.2, 3.6, -2.2], [-3.1, 3.85, -1.2]], thick: [0.16, 0.014], toward: 'z' },
    { points: [[-4.3, 2.78, -3.75], [-3.7, 3.5, -4.6], [-2.8, 3.9, -5.6]], thick: [0.1, 0.013], toward: 'x' },
  ],
  right: [
    { points: [[7.0, 0.2, -0.6], [6.75, 0.9, -0.7], [6.0, 1.65, -0.95], [4.9, 2.25, -1.35], [3.7, 2.6, -1.85], [2.5, 2.65, -2.4]], thick: [0.3, 0.018], toward: 'x' },
    { points: [[6.35, 1.35, -0.85], [6.4, 2.3, -0.3], [6.5, 3.3, 0.2], [6.0, 4.2, 0.7]], thick: [0.18, 0.016], toward: 'z' },
    { points: [[5.2, 2.12, -1.25], [4.9, 2.95, -2.0], [4.3, 3.5, -3.0], [3.4, 3.7, -3.9]], thick: [0.1, 0.013], toward: 'z' },
  ],
  back: [
    { points: [[1.5, 0.2, -11.0], [1.45, 0.95, -10.85], [1.15, 1.85, -10.3], [0.65, 2.7, -9.3], [0.15, 3.3, -8.0], [-0.3, 3.45, -6.7]], thick: [0.33, 0.02], toward: 'z' },
    { points: [[1.3, 1.5, -10.55], [1.9, 2.5, -10.8], [2.35, 3.6, -10.8], [2.6, 4.7, -10.4]], thick: [0.2, 0.018], toward: 'x' },
    { points: [[0.85, 2.4, -9.7], [1.5, 3.2, -9.0], [2.3, 3.75, -8.1], [2.9, 3.85, -7.2]], thick: [0.11, 0.014], toward: 'x' },
    { points: [[0.9, 2.3, -9.8], [-0.1, 3.2, -9.9], [-1.2, 3.8, -9.6]], thick: [0.1, 0.014], toward: 'x' },
  ],
} as const satisfies Record<string, readonly Bough[]>;

/** 가지를 지나는 매끈한 곡선을 `count`칸으로 나눈 자리와 굵기 */
export function sampleBough({ points, thick }: Bough, count: number): BoughSample[] {
  const last = points.length - 1;
  return Array.from({ length: count + 1 }, (_, i) => {
    const s = (i / count) * last;
    const k = Math.min(last - 1, Math.floor(s));
    const t = s - k;
    const [b, c] = [points[k], points[k + 1]];
    const a = points[k - 1] ?? b;
    const d = points[k + 2] ?? c;
    const at = [0, 1, 2].map((m) => 0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t ** 3)) as [number, number, number];
    return { at, radius: thick[1] + (thick[0] - thick[1]) * (1 - i / count) ** 0.8 };
  });
}

const OVERHEAD = Object.values(BOUGHS).flatMap((tree) => tree.flatMap((bough) => sampleBough(bough, 40)));
/** 카메라와 가지 겉 사이의 틈 */
const ROOM = 0.34;

/** 누운 줄기 밑에서 카메라가 오를 수 있는 높이. 줄기에 다가갈수록 부드럽게 낮아진다 */
export function underBoughs(x: number, z: number, most: number): number {
  let top = most;
  for (const { at, radius } of OVERHEAD) {
    const room = radius + ROOM;
    const d2 = (at[0] - x) ** 2 + (at[2] - z) ** 2;
    if (d2 < room * room) top = Math.min(top, at[1] - Math.sqrt(room * room - d2));
  }
  return top;
}
