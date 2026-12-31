import { newCanvas } from './canvasArt';

/**
 * 그린 미리 보기 (docs/content/home/drawnPreview.md): `contents.json`의 `"preview": { "draw": "<이름>" }`이면
 * 리소스 그림 대신 코드로 캔버스에 한 번 그려 모니터와 액정에 띄운다. R2 그림이 아직 없는 콘텐츠를 목록에 놓을 때 쓴다.
 * 캔버스는 한 번만 그리고 다시 그리지 않는다 (모니터는 바뀔 때만 다시 그린다).
 * 진짜 장면을 찍어 넣으면(`preview/<콘텐츠>`) `"image"`로 바꾸고 여기서 지운다.
 */

/** 그린 미리 보기 크기: 모니터 화면 타깃(640 × 480)과 같아 늘리지 않는다 */
export const DRAWN_PREVIEW_SIZE = { width: 640, height: 480 };

/** 그림 하나: 주어진 크기의 캔버스에 칠한다 */
type Painter = (context: CanvasRenderingContext2D, width: number, height: number) => void;

/** 지금은 모두 진짜 장면 그림이라 비어 있다 (2026-12-31) */
const PICTURES: Readonly<Record<string, Painter>> = {};

/** 등록된 그린 미리 보기 이름 (테스트가 `contents.json`과 맞춰 본다) */
export const DRAWN_PREVIEW_NAMES: readonly string[] = Object.keys(PICTURES);

/** `name`의 그림을 새 캔버스에 칠해 돌려준다. 모르는 이름이거나 2D 캔버스가 없으면 `null` */
export function drawPreview(name: string): HTMLCanvasElement | null {
  const make = Object.hasOwn(PICTURES, name) ? PICTURES[name] : undefined;
  const canvas = newCanvas(DRAWN_PREVIEW_SIZE.width, DRAWN_PREVIEW_SIZE.height);
  const context = canvas.getContext('2d');
  if (!make || !context) return null;
  make(context, canvas.width, canvas.height);
  return canvas;
}
