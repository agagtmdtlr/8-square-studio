import { findAssetUrl } from '../../../lib/assets/assetUrl';
import { youtubeThumbnails } from '../../../lib/linkMap';
import { drawPreview } from '../drawnPreviews';
import { studioWorks, type Work } from './works';

/** 사이트 이름 (사용자의 게임 회사) */
export const STUDIO_NAME = '8 Square Studio';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** WebGPU가 없을 때 두는 CSS 도형 정물 */
const STILL_LIFE = ['arch', 'jade', 'moon', 'stairs', 'frost', 'ribbed', 'gold', 'half-a', 'half-b', 'wedge'];

/** 첫 화면: 블록 밭은 뒤의 캔버스가 그리고, 그릴 수 없으면(`fallback`) CSS 도형을 둔다 */
function hero(fallback: boolean): HTMLElement {
  const section = el('section', 'st-hero');
  section.append(el('div', 'st-floor'));
  const title = el('div', 'st-title');
  title.append(el('h1', undefined, STUDIO_NAME), el('p', undefined, 'Game Studio'));
  const jump = el('a', 'st-jump', 'Web Works ↓');
  jump.href = '#st-works';
  title.append(jump);
  section.append(title);
  if (fallback) {
    const stage = el('div', 'st-stage');
    stage.setAttribute('aria-hidden', 'true');
    for (const name of STILL_LIFE) stage.append(el('i', `st-o st-${name}`));
    section.append(stage);
  }
  return section;
}

function previewOf(work: Work): HTMLElement {
  const box = el('div', 'st-thumb');
  const p = work.preview;
  if (p.kind === 'image') {
    const url = findAssetUrl(p.asset);
    if (url) {
      const img = el('img');
      // 방 씬이 같은 그림을 CORS로 받아 픽셀을 읽으므로 같은 방식으로 받아 캐시를 함께 쓴다
      img.crossOrigin = 'anonymous';
      img.src = url;
      img.alt = '';
      img.loading = 'lazy';
      box.append(img);
    }
  } else if (p.kind === 'video') {
    const url = findAssetUrl(p.asset);
    if (url) {
      const video = el('video');
      video.crossOrigin = 'anonymous';
      video.src = url;
      video.muted = true;
      video.loop = true;
      video.autoplay = true;
      video.playsInline = true;
      box.append(video);
    }
  } else if (p.kind === 'youtube') {
    const img = el('img');
    img.src = youtubeThumbnails(p.videoId).large;
    img.alt = '';
    img.loading = 'lazy';
    box.append(img);
  } else {
    const canvas = drawPreview(p.name);
    if (canvas) box.append(canvas);
  }
  return box;
}

function tile(work: Work): HTMLElement {
  const a = el('a', 'st-tile');
  a.href = work.href;
  if (work.external) {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  }
  // 작품 이름은 화면에 쓰지 않고 읽어 주는 도구에만 남긴다 (2027-01-02 사용자 요청)
  a.setAttribute('aria-label', work.title);
  a.append(previewOf(work));
  if (work.tech === null) return a;
  // 작품을 여는 링크 안에 링크를 또 넣을 수 없어 나란히 두고, 그림 아래 오른쪽에 놓는다
  const cell = el('div', 'st-cell');
  const tech = el('a', 'st-tech', '기술 문서');
  tech.href = work.tech;
  // 새 탭: 같은 탭에서 갔다 돌아오면 보던 목록 자리를 잃는다
  tech.target = '_blank';
  tech.rel = 'noopener';
  tech.setAttribute('aria-label', `${work.title} 기술 문서`);
  cell.append(a, tech);
  return cell;
}

function sectionHead(id: string | null, name: string, count?: string): HTMLElement {
  const head = el('div', 'st-head');
  const h = el('h2', undefined, name);
  if (id) h.id = id;
  head.append(h);
  if (count) head.append(el('span', undefined, count));
  return head;
}

function games(): HTMLElement {
  const section = el('section', 'st-section');
  section.append(sectionHead(null, 'Games'));
  const grid = el('div', 'st-grid');
  // 게임 소개와 스토어 링크는 사용자가 알려 주면 채운다 (스토어 링크 전에는 어디에도 연결하지 않는다)
  const pawn = el('div', 'st-tile st-soon');
  pawn.append(el('div', 'st-thumb st-thumb-soon'), el('b', undefined, '폰들의 마을'), el('small', undefined, '스토어 링크 준비 중'));
  grid.append(pawn);
  section.append(grid);
  return section;
}

function works(): HTMLElement {
  const list = studioWorks();
  const section = el('section', 'st-section');
  section.id = 'st-works';
  section.append(sectionHead(null, 'Web Works', String(list.length)));
  const grid = el('div', 'st-grid');
  for (const work of list) grid.append(tile(work));
  section.append(grid);
  return section;
}

/** 페이지 전체. 회사 소개와 연락처 구역은 내용이 정해지면 더한다 (2026-12-30 사용자 승인: 그때까지 숨긴다) */
export function buildStudioPage(fallback: boolean): HTMLElement {
  const page = el('div', 'st-page');
  const nav = el('nav', 'st-nav');
  nav.append(el('span', undefined, STUDIO_NAME));
  page.append(nav, hero(fallback), games(), works(), el('footer', 'st-foot', `© ${STUDIO_NAME}`));
  return page;
}
