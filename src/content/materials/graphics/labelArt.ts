import type { Canvas2D } from '../../../lib/texture';
import { LABEL_SIZE, LABEL_TEXT, MATERIAL_STYLES } from '../styles';

// 재질 이름표 그림 (docs/content/materials.md)

/** 이름표 그림 한 줄의 픽셀 크기. 줄 비율은 이름표 비율(`LABEL_SIZE`)과 같다 */
const ROW_WIDTH = 768;
const ROW_HEIGHT = Math.round((ROW_WIDTH * LABEL_SIZE.height) / LABEL_SIZE.width);
/** 글꼴: 리소스 없이 기기 글꼴 */
const FONT = `600 ${Math.round(ROW_HEIGHT * LABEL_TEXT)}px system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", Roboto, sans-serif`;
/** 글자 색 (sRGB). 따뜻한 옅은 회색, 블룸 문턱 아래 */
const COLOR = '#cfc8c0';

/** 이름표 그림의 픽셀 크기 (이름을 세로로 쌓은 한 장) */
export const LABEL_ART_SIZE = { width: ROW_WIDTH, height: ROW_HEIGHT * MATERIAL_STYLES.length } as const;

/** 이름표 그림을 2D 문맥에 그린다 (줄 `i` = 스타일 `i`. `MaterialsGpuScene`의 `CanvasTexture`가 쓴다) */
export function paintMaterialLabels(g: Canvas2D): void {
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.font = FONT;
  g.fillStyle = COLOR;
  MATERIAL_STYLES.forEach((style, i) => g.fillText(style.label, ROW_WIDTH / 2, ROW_HEIGHT * (i + 0.5)));
}
