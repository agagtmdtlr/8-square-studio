import type { CameraView } from '../../runtime/frame';
import { BODY_BOTTOM, BODY_RADIUS } from './cushion';

/** 재질 스타일 아홉 가지의 번호 (docs/plans/materialStyles.md) */
export type MaterialStyleId = 'frosted' | 'quicksand' | 'cathode' | 'titanium' | 'clay' | 'aurora' | 'sunset' | 'jelly' | 'toon';

export interface MaterialStyle {
  readonly id: MaterialStyleId;
  /** 이름표 */
  readonly label: string;
}

/** 늘어놓는 차례로 적은 아홉 스타일: 속이 비치는 셋, 스스로 빛나는 셋, 빛을 받는 셋 */
export const MATERIAL_STYLES: readonly MaterialStyle[] = [
  { id: 'frosted', label: '서리 막' },
  { id: 'sunset', label: '노을' },
  { id: 'jelly', label: '젤리' },
  { id: 'quicksand', label: '흐르는 모래' },
  { id: 'cathode', label: '브라운관' },
  { id: 'aurora', label: '오로라' },
  { id: 'titanium', label: '솔질 금속' },
  { id: 'clay', label: '흰 점토' },
  { id: 'toon', label: '만화 칠' },
];

/** 줄마다 놓는 수. 화면 비율에서 샘플이 더 크게 보이는 쪽을 고른다: 가로 화면 5 + 4, 세로 화면 3 × 3 */
const ROWS: readonly (readonly number[])[] = [
  [5, 4],
  [3, 3, 3],
];
/** 샘플 사이 간격 (월드 단위). 어느 각도로 돌려도 옆 샘플과 닿지 않는다 */
export const SPACING = { x: 2.6, y: 2.5 } as const;
/** 화면 가장자리 여백 */
const MARGIN = 0.15;
/** 카메라가 가운데 앞에서 떨어진 거리 */
const CAMERA_DISTANCE = 20;

/** 이름표 한 장의 크기 (월드 단위, 배율 1일 때)와 글자 높이의 몫 */
export const LABEL_SIZE = { width: 1.9, height: 0.4 } as const;
export const LABEL_TEXT = 0.55;
/** 이름표 가운데가 샘플 가운데에서 내려온 거리 */
export const LABEL_DROP = -BODY_BOTTOM + 0.42;
/** 화면에서 이름 글자의 높이 (CSS 픽셀): 작은 화면에서도 읽히고 큰 화면에서도 튀지 않게 */
const LABEL_PIXELS = { min: 13, max: 20, perUnit: 0.13 } as const;

export interface Layout {
  /** 샘플마다 가운데 */
  readonly centers: readonly (readonly [number, number, number])[];
  /** 화면 세로 절반에 들어오는 길이 (월드 단위) */
  readonly halfHeight: number;
}

/** `aspect`(가로:세로)에 맞춘 자리. 이름표까지 모두 화면에 들어온다 */
export function layoutFor(aspect: number): Layout {
  const above = BODY_RADIUS + MARGIN;
  const below = LABEL_DROP + LABEL_SIZE.height / 2 + MARGIN;
  const fits = ROWS.map((rows) => {
    const halfWidth = ((Math.max(...rows) - 1) / 2) * SPACING.x + BODY_RADIUS + MARGIN;
    const halfHeight = ((rows.length - 1) * SPACING.y + above + below) / 2;
    return { rows, halfHeight: Math.max(halfHeight, halfWidth / Math.max(0.1, aspect)) };
  });
  const { rows, halfHeight } = fits.reduce((best, fit) => (fit.halfHeight < best.halfHeight ? fit : best));
  // 이름표가 아래에만 있으니 그만큼 올려 가운데를 맞춘다
  const top = ((rows.length - 1) / 2) * SPACING.y + (below - above) / 2;
  const centers = rows.flatMap((count, row) =>
    Array.from({ length: count }, (_, col): [number, number, number] => [(col - (count - 1) / 2) * SPACING.x, top - row * SPACING.y, 0]),
  );
  return { centers, halfHeight };
}

/** 이름표 그림(이름을 세로로 쌓은 한 장)에서 `index`번 줄의 uv 범위 [아래 v, 위 v]. 첫 줄이 그림 맨 위다 */
export function labelRowV(index: number, count = MATERIAL_STYLES.length): [number, number] {
  return [1 - (index + 1) / count, 1 - index / count];
}

/** 이름표의 배율: 글자가 화면에서 읽히는 크기가 되게. `pixelsPerUnit`은 월드 길이 1이 차지하는 CSS 픽셀 */
export function labelScale(pixelsPerUnit: number): number {
  const pixels = Math.min(LABEL_PIXELS.max, Math.max(LABEL_PIXELS.min, pixelsPerUnit * LABEL_PIXELS.perUnit));
  return Math.min(pixels / (pixelsPerUnit * LABEL_SIZE.height * LABEL_TEXT), SPACING.x / LABEL_SIZE.width);
}

/** 고정 카메라: 어느 비율에서도 모두 들어오게 시야각을 맞춘다. `aspect`는 가로:세로 */
export function cameraView(aspect: number): CameraView {
  return { position: [0, 0, CAMERA_DISTANCE], target: [0, 0, 0], up: [0, 1, 0], fovY: 2 * Math.atan(layoutFor(aspect).halfHeight / CAMERA_DISTANCE), near: 1, far: 100 };
}
