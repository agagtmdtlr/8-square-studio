import contentsJson from '../contents.json';
import { contentIdOf, techHref } from '../../../lib/contentFrame';
import { TECH_PAGES } from '../../techPages';
import { loadContents, newestFirst, targetLink, type LinkedContent } from '../../../lib/linkMap';

/** 그리드에 놓을 웹 작품 하나 */
export interface Work {
  readonly title: string;
  readonly href: string;
  readonly external: boolean;
  /** 기술 페이지 주소. 없는 작품은 `null` */
  readonly tech: string | null;
  readonly preview: LinkedContent['preview'];
}

/** 메인 목록(`home/contents.json`)에서 숨김을 뺀 작품, 최근 것부터 (`loadContents`가 숨김을 뺀다) */
export function studioWorks(data: unknown = contentsJson): Work[] {
  return newestFirst(loadContents(data)).map((c) => {
    const link = targetLink(c.open);
    const id = link.external ? null : contentIdOf(link.href);
    return { title: c.title, preview: c.preview, ...link, tech: id !== null && Object.hasOwn(TECH_PAGES, id) ? techHref(id) : null };
  });
}
