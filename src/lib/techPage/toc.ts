import { el, link } from './dom';
import type { TechPage } from './types';

/** 목차의 한 줄. `id`는 본문에서 그 자리의 id다 */
export interface TocItem {
  readonly id: string;
  readonly title: string;
  /** 단계 번호 */
  readonly number?: number;
  readonly items: readonly { readonly id: string; readonly title: string }[];
}

export const PREPARE = { id: 'prepare', title: 'CPU에서 GPU로' } as const;
export const PASSES = { id: 'passes', title: 'Pass와 결과물' } as const;
export const SOURCES = { id: 'references', title: '참고 자료와 출처' } as const;
/** 큰 자리 안 `index`번째 작은 제목의 id */
export const partId = (section: string, index: number): string => `${section}-${index + 1}`;

const parts = (section: string, list: readonly { readonly title: string }[]) => list.map(({ title }, i) => ({ id: partId(section, i), title }));

/** 페이지 자료에서 목차를 뽑는다. 본문과 같은 차례다 */
export const tocOf = (page: TechPage): TocItem[] => [
  { ...PREPARE, items: parts(PREPARE.id, page.prepare) },
  { ...PASSES, items: [] },
  ...page.stages.map((stage, i) => ({ id: stage.id, title: stage.title, number: i + 1, items: parts(stage.id, stage.why) })),
  { ...SOURCES, items: [] },
];

const label = (item: TocItem): string => (item.number === undefined ? item.title : `${item.number}. ${item.title}`);

/** 왼쪽에 숨겨 두고 단추로 펴는 목차. 펴면 본문이 옆으로 비켜서고, 지금 읽는 자리를 표시한다 */
export function tocPanel(toc: readonly TocItem[], page: HTMLElement): { readonly button: HTMLElement; readonly panel: HTMLElement; readonly follow: () => void } {
  const button = el('button', 'tp-toc-button');
  button.type = 'button';
  const links = toc.map((item) => link(`#${item.id}`, label(item), false));
  const panel = el(
    'nav',
    'tp-toc',
    el('h2', undefined, '목차'),
    el('ul', undefined, ...toc.map((item, i) => el('li', undefined, links[i], ...(item.items.length > 0 ? [el('ul', undefined, ...item.items.map((part) => el('li', undefined, link(`#${part.id}`, part.title, false))))] : [])))),
  );
  panel.id = 'toc';
  panel.setAttribute('aria-label', '목차');
  button.setAttribute('aria-controls', panel.id);

  /** 화면 위쪽 40% 선까지 올라온 마지막 자리 */
  const reached = (ids: readonly string[]): number => ids.filter((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= window.innerHeight * 0.4).length - 1;
  const sections = toc.map((item) => item.id);
  const places = toc.flatMap((item) => [item.id, ...item.items.map((part) => part.id)]);

  let current = -1;
  const reveal = () => {
    const a = links[current];
    if (a) panel.scrollTop = a.offsetTop - panel.clientHeight / 3;
  };
  const mark = () => {
    const next = reached(sections);
    if (next === current) return;
    links[current]?.removeAttribute('aria-current');
    links[next]?.setAttribute('aria-current', 'location');
    current = next;
    if (!panel.hidden && !panel.matches(':hover')) reveal();
  };

  const show = (open: boolean) => {
    panel.hidden = !open;
    page.classList.toggle('tp-beside-toc', open);
    button.textContent = open ? '목차 숨기기' : '목차 펼치기';
    button.setAttribute('aria-expanded', String(open));
  };
  show(false);
  button.addEventListener('click', () => {
    // 본문 너비가 바뀌어도 읽던 자리를 그 높이에 붙들어 둔다
    const place = document.getElementById(places[reached(places)] ?? '');
    const top = place?.getBoundingClientRect().top ?? 0;
    show(Boolean(panel.hidden));
    if (place) window.scrollBy({ top: place.getBoundingClientRect().top - top, behavior: 'instant' });
    mark();
    if (!panel.hidden) reveal();
  });
  return {
    button,
    panel,
    follow: () => {
      window.addEventListener('scroll', mark, { passive: true });
      window.addEventListener('resize', mark);
      mark();
    },
  };
}
