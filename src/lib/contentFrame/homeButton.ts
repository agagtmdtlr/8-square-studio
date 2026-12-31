import { homeHrefOf, techHref } from '.';

/** 공용 "메인으로" 버튼의 클래스 (`style.css`의 `.home-menu`) */
export const HOME_MENU_CLASS = 'home-menu';
/** 그 옆 기술 페이지 단추의 클래스 */
export const TECH_LINK_CLASS = 'tech-link';

/**
 * 메인 페이지가 아닌 모든 콘텐츠의 아래쪽 가운데에 "메인 씬으로 돌아가기" 버튼을 하나 띄운다 (2026-12-26 사용자 요청: 공용 메뉴).
 * 콘텐츠마다 따로 달지 않고 `main.ts`가 한 번 부른다. 시작·멈춤 카드(`#screen`)의 "메인으로"와 달리 플레이 중에도 늘 보인다.
 * 틀 안(`isInContentFrame`)이면 `routeHomeLinksToParent`가 누르기를 받아 메모리에 남은 메인 페이지로 바로 돌아가고,
 * 틀 밖(주소로 바로 연 콘텐츠)이면 평범한 링크로 메인 페이지 주소로 간다.
 * 포인터 잠금 중에는 마우스가 잠겨 누를 수 없으니 Esc로 잠금을 풀고 누른다.
 */
export function showHomeMenu(host: HTMLElement = document.body): HTMLAnchorElement {
  const link = document.createElement('a');
  link.className = HOME_MENU_CLASS;
  link.href = homeHrefOf(window.location.href);
  link.textContent = '← 메인으로';
  link.title = '메인 씬으로 돌아가기';
  host.append(link);
  return link;
}

/**
 * "메인으로" 단추 옆에 그 작품의 기술 페이지(`?tech=<id>`)로 가는 단추를 띄운다 (2027-01-01 사용자 승인).
 * 콘텐츠 틀(iframe) 안에서 눌러도 문서가 틀에 갇히지 않게 맨 위 창에서 연다. 뒤로 가기로 돌아온다.
 */
export function showTechLink(contentId: string, host: HTMLElement = document.body): HTMLAnchorElement {
  const link = document.createElement('a');
  link.className = `${HOME_MENU_CLASS} ${TECH_LINK_CLASS}`;
  link.href = techHref(contentId);
  link.target = '_top';
  link.textContent = '기술 페이지';
  link.title = '이 작품을 어떻게 그리는지 보기';
  host.append(link);
  return link;
}
