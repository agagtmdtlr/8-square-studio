import contentsJson from '../contents.json';
import { loadContents, newestFirst, targetLink, type LinkedContent } from '../../../lib/linkMap';

/** 그리드에 놓을 웹 작품 하나 */
export interface Work {
  readonly title: string;
  readonly href: string;
  readonly external: boolean;
  readonly preview: LinkedContent['preview'];
}

/** 메인 목록(`home/contents.json`)에서 숨김을 뺀 작품, 최근 것부터 (`loadContents`가 숨김을 뺀다) */
export function studioWorks(data: unknown = contentsJson): Work[] {
  return newestFirst(loadContents(data)).map((c) => ({ title: c.title, preview: c.preview, ...targetLink(c.open) }));
}
