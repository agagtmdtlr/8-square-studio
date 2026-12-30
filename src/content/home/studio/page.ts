import { findAssetUrl } from '../../../lib/assets/assetUrl';
import { youtubeThumbnails } from '../../../lib/linkMap';
import { PATTERN_IDS, PATTERN_NAMES, type PatternId } from './patterns';
import { studioWorks, type Work } from './works';

/** 사이트 이름 (사용자의 게임 회사) */
export const STUDIO_NAME = '8 Square Studio';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** 정물: 도형마다 재질 느낌의 면을 입힌 CSS 도형. 그림은 docs/content/home/studio.md "정물" 참고 */
const STILL_LIFE = ['arch', 'jade', 'moon', 'stairs', 'frost', 'ribbed', 'gold', 'half-a', 'half-b', 'wedge'];

/** 첫 화면: 3D 격자는 뒤의 캔버스가 그리고, 그릴 수 없으면(`fallback`) CSS 도형을 둔다 */
function hero(fallback: boolean, pattern: PatternId, onPattern: (id: PatternId) => void): HTMLElement {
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
  } else {
    const switcher = el('div', 'st-switch');
    for (const id of PATTERN_IDS) {
      const button = el('button', id === pattern ? 'on' : '', PATTERN_NAMES[id]);
      button.type = 'button';
      button.onclick = () => {
        switcher.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === button));
        onPattern(id);
      };
      switcher.append(button);
    }
    section.append(switcher);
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
      img.src = url;
      img.alt = '';
      img.loading = 'lazy';
      box.append(img);
    }
  } else if (p.kind === 'video') {
    const url = findAssetUrl(p.asset);
    if (url) {
      const video = el('video');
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
  a.append(previewOf(work), el('b', undefined, work.title));
  return a;
}

function sectionHead(id: string | null, name: string, count?: string): HTMLElement {
  const head = el('div', 'st-head');
  const h = el('h2', undefined, name);
  if (id) h.id = id;
  head.append(h);
  if (count) head.append(el('span', undefined, count));
  return head;
}

/** 빈자리 타일: 내용이 정해지면 채운다 */
const placeholder = (text: string): HTMLElement => el('div', 'st-tile st-empty', text);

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

function about(): HTMLElement {
  const section = el('section', 'st-section st-two');
  const a = el('div');
  a.append(sectionHead(null, 'About'), placeholder('회사 소개 준비 중'));
  const c = el('div');
  c.append(sectionHead(null, 'Contact'), placeholder('연락처 준비 중'));
  section.append(a, c);
  return section;
}

/** 페이지 전체 */
export function buildStudioPage(fallback: boolean, pattern: PatternId, onPattern: (id: PatternId) => void): HTMLElement {
  const page = el('div', 'st-page');
  const nav = el('nav', 'st-nav');
  nav.append(el('span', undefined, STUDIO_NAME));
  page.append(nav, hero(fallback, pattern, onPattern), games(), works(), about(), el('footer', 'st-foot', `© ${STUDIO_NAME}`));
  return page;
}
