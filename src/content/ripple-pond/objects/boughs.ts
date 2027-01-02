/** 나무마다 다른 뼈대 (docs/content/ripplePond.md "나무의 자란 모양"). 모형과 카메라가 함께 읽는다 */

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

/** 첫 가지가 밑동에서 자라는 줄기고, 나머지는 거기서 갈라진다. 나무마다 자란 모양이 다르다 */
export const BOUGHS = {
  // 물 위로 길게 누운 버드나무
  left: [
    { points: [[-7.0, 0.2, -4.6], [-6.85, 0.85, -4.5], [-6.3, 1.65, -4.25], [-5.2, 2.4, -3.95], [-3.8, 2.95, -3.65], [-2.3, 3.15, -3.5], [-0.9, 2.95, -3.6]], thick: [0.36, 0.02], toward: 'x' },
    { points: [[-6.5, 1.4, -4.35], [-6.55, 2.3, -4.8], [-6.75, 3.3, -5.3], [-6.4, 4.4, -5.7]], thick: [0.21, 0.02], toward: 'z' },
    { points: [[-5.5, 2.22, -4.05], [-5.0, 3.0, -3.2], [-4.2, 3.6, -2.2], [-3.1, 3.85, -1.2]], thick: [0.16, 0.014], toward: 'z' },
    { points: [[-4.3, 2.78, -3.75], [-3.7, 3.5, -4.6], [-2.8, 3.9, -5.6]], thick: [0.1, 0.013], toward: 'x' },
  ],
  // 낮게 기었다가 빛을 찾아 다시 일어선 나무
  elbow: [
    { points: [[7.0, 0.2, -0.6], [6.75, 0.62, -0.68], [6.2, 0.92, -0.9], [5.55, 1.3, -1.2], [5.2, 2.05, -1.4], [5.2, 3.0, -1.35], [5.5, 4.2, -1.1]], thick: [0.27, 0.03], toward: 'x' },
    { points: [[5.2, 2.1, -1.4], [4.75, 2.85, -1.9], [3.9, 3.35, -2.5], [3.0, 3.5, -3.0]], thick: [0.12, 0.016], toward: 'x' },
    { points: [[5.2, 2.9, -1.35], [4.8, 3.6, -0.8], [4.2, 4.1, -0.1], [3.6, 4.2, 0.5]], thick: [0.09, 0.014], toward: 'z' },
    { points: [[5.25, 1.95, -1.38], [5.8, 2.8, -1.9], [6.3, 3.5, -2.5]], thick: [0.09, 0.014], toward: 'x' },
    { points: [[6.3, 0.9, -0.86], [6.5, 1.7, -0.4], [6.7, 2.6, 0.1], [6.6, 3.3, 0.5]], thick: [0.08, 0.013], toward: 'z' },
  ],
  // 굽이치며 오른 노목. 가지가 옆으로 누워 잎이 층을 이룬다
  winding: [
    { points: [[1.5, 0.2, -11.0], [1.95, 0.95, -10.85], [1.6, 1.75, -10.5], [0.8, 2.35, -10.35], [0.75, 3.1, -10.65], [1.4, 3.75, -10.65], [1.5, 4.7, -10.5]], thick: [0.3, 0.04], toward: 'x' },
    { points: [[0.85, 2.32, -10.36], [0.1, 2.5, -9.9], [-0.7, 2.4, -9.5], [-1.5, 2.55, -9.1]], thick: [0.12, 0.018], toward: 'x' },
    { points: [[1.72, 1.55, -10.6], [2.5, 2.0, -10.3], [3.2, 1.95, -9.9], [3.9, 2.15, -9.7]], thick: [0.12, 0.018], toward: 'x' },
    { points: [[0.74, 3.0, -10.62], [-0.1, 3.4, -10.6], [-0.9, 3.35, -10.4]], thick: [0.09, 0.016], toward: 'x' },
    { points: [[1.35, 3.7, -10.65], [2.1, 3.85, -10.3], [2.8, 3.8, -9.9]], thick: [0.08, 0.015], toward: 'x' },
  ],
  // 한 뿌리에서 여러 줄기가 부챗살로 선 어린 나무
  clump: [
    { points: [[-4.6, 0.2, -11.1], [-4.55, 1.4, -11.0], [-4.35, 2.8, -10.95], [-4.4, 4.2, -10.9], [-4.2, 5.5, -10.8]], thick: [0.1, 0.012], toward: 'x' },
    { points: [[-4.62, 0.3, -11.1], [-4.95, 1.4, -11.0], [-5.4, 2.7, -10.9], [-5.65, 4.0, -10.85], [-6.1, 5.0, -10.8]], thick: [0.085, 0.011], toward: 'x' },
    { points: [[-4.58, 0.3, -11.08], [-4.2, 1.2, -10.8], [-3.7, 2.3, -10.5], [-3.45, 3.4, -10.3], [-3.0, 4.3, -10.0]], thick: [0.085, 0.011], toward: 'x' },
    { points: [[-4.6, 0.3, -11.07], [-4.75, 1.2, -10.7], [-4.85, 2.2, -10.2], [-5.1, 3.2, -9.8], [-5.1, 4.0, -9.4]], thick: [0.075, 0.01], toward: 'z' },
    { points: [[-4.58, 0.3, -11.07], [-4.3, 1.0, -10.8], [-4.05, 1.9, -10.2], [-4.0, 2.8, -9.7]], thick: [0.06, 0.009], toward: 'z' },
  ],
  // 낮은 데서 둘로 크게 갈라진 나무
  forked: [
    { points: [[-7.1, 0.2, 2.6], [-7.05, 0.75, 2.6], [-6.95, 1.6, 2.05], [-6.65, 2.7, 1.3], [-6.6, 3.8, 0.8], [-6.2, 4.7, 0.5]], thick: [0.23, 0.02], toward: 'z' },
    { points: [[-7.06, 0.72, 2.6], [-6.85, 1.5, 3.15], [-6.4, 2.45, 3.7], [-6.3, 3.4, 4.1], [-5.8, 4.3, 4.4]], thick: [0.16, 0.016], toward: 'z' },
    { points: [[-6.8, 2.1, 1.7], [-6.1, 2.8, 1.9], [-5.4, 3.5, 2.1], [-4.9, 3.8, 2.5]], thick: [0.085, 0.013], toward: 'x' },
    { points: [[-6.63, 2.9, 1.2], [-6.9, 3.6, 0.3], [-6.8, 4.2, -0.5]], thick: [0.07, 0.013], toward: 'z' },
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
