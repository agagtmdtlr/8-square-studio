import { ROOM_CONTENT_ID } from '../../lib/contentFrame';
import { loadContents, newestFirst, type LinkedContent } from '../../lib/linkMap';

/** 방의 모니터·게임기에 띄우는 콘텐츠: 최근 것부터, 방 자신은 뺀다 (방도 작품 목록 `contents.json`에 있다) */
export const roomContents = (data: unknown): LinkedContent[] =>
  newestFirst(loadContents(data)).filter(({ open }) => open.kind !== 'content' || open.contentId !== ROOM_CONTENT_ID);
