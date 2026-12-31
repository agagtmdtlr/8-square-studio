/** 방 사진 첫 화면의 자리들. 좌표는 모두 원본 사진의 픽셀(너비 4000, 위가 0)이다 */
export type RoomShape = 'wide' | 'tall';
type Eye = readonly [x: number, y: number, rx: number, ry: number];

export const LAYOUTS: Readonly<Record<RoomShape, { canvas: readonly [x0: number, y0: number, width: number, height: number]; eyes: readonly [Eye, Eye] }>> = {
  wide: { canvas: [0, -1000, 4000, 3370], eyes: [[2259.7, 1573.2, 14.5, 16.3], [2304.4, 1575.1, 14.4, 16.3]] },
  tall: { canvas: [1600, -1500, 1880, 4400], eyes: [[2512, 1747.7, 8.9, 10], [2539.4, 1748.8, 8.9, 10]] },
};

/** 모니터 화면의 네 귀퉁이 (왼쪽 위부터 시계 방향) */
export const SCREENS: readonly (readonly (readonly [number, number])[])[] = [
  [[300, 357], [1656, 537], [1621, 1215], [297, 1350]],
  [[1677, 638], [3070, 718], [2997, 1494], [1637, 1390]],
];

export interface RoomView {
  readonly shape: RoomShape;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 휴대폰 배치에서 큰 8의 위끝 (여백을 둔 자리) */
const TALL_TOP = -300;
const FLOOR = 2370;

/** 화면 비율이 보여 줄 사진의 네모. 너비를 꽉 채우고 책상 쪽(아래)에 맞춘다 */
export function roomView(aspect: number): RoomView {
  const shape: RoomShape = aspect < 0.72 ? 'tall' : 'wide';
  const [x, y0, width, full] = LAYOUTS[shape].canvas;
  const height = width / aspect;
  const bottom = shape === 'wide' ? FLOOR : Math.max(FLOOR, Math.min(y0 + full, TALL_TOP + height));
  return { shape, x, y: bottom - height, width, height };
}

/** 사진 픽셀 → 화면 그림 uv(왼쪽 위 0)의 사영 변환 (행 차례 3×3) */
export function screenMatrix(q: readonly (readonly [number, number])[]): number[] {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / det;
  const h = (dx1 * dy3 - dx3 * dy1) / det;
  const [a, b, c, d, e, f] = [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0];
  const inv = [e - f * h, c * h - b, b * f - c * e, f * g - d, a - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
  return inv.map((v) => v / inv[8]);
}
