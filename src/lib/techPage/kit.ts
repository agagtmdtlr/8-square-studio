import { assetUrl, type AssetId } from '../assets/assetUrl';
import type { TechShot, TechSource } from './types';

/** 작품의 단계 그림. 그림은 `tools/tech/capture.mjs`가 같은 단계 주소를 실제로 그려 찍은 것이다 */
export const techShots =
  <Stage extends string>(content: string) =>
  (stage: Stage, label: string): TechShot => ({ stage, label, src: assetUrl(`tech/${content}/${stage}` as AssetId) });

/** 보일 코드의 소스 (`?raw`로 읽은 글) */
export const source = (path: string, text: string): TechSource => ({ path, text });
