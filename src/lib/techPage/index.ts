import { contentHref } from '../contentFrame';
import { takeExcerpt } from './excerpt';
import { highlight } from './highlight';
import { mathElement } from './math';
import type { TechExcerpt, TechPage, TechReference, TechShot, TechStage, TechWhy } from './types';
import './techPage.css';

export { takeExcerpt } from './excerpt';
export type * from './types';

/** 기술 페이지를 고르는 주소 쿼리: `?tech=<콘텐츠 id>` */
export const TECH_PARAM = 'tech';
export const techIdOf = (search: string): string | null => new URLSearchParams(search).get(TECH_PARAM);

export interface TechPageOptions {
  /** 소스 링크가 가리킬 저장소의 커밋 (또는 브랜치) 주소. 끝에 `/`가 없다 */
  readonly repository: string;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
};

const link = (href: string, text: string, external = true): HTMLAnchorElement => {
  const a = el('a', undefined, text);
  a.href = href;
  if (external) {
    a.target = '_blank';
    a.rel = 'noopener';
  }
  return a;
};

const picture = (shot: TechShot, lazy = true): HTMLImageElement => {
  const img = el('img');
  img.width = 1600;
  img.height = 900;
  img.alt = shot.label;
  if (lazy) img.loading = 'lazy';
  img.src = shot.src;
  return img;
};

/** 앞 단계와 이 단계를 겹쳐 두고 경계를 끌어 견준다 */
function compare(before: TechShot, after: TechShot): HTMLElement {
  const box = el('div', 'tp-compare');
  const top = picture(before);
  top.className = 'tp-before';
  const range = el('input');
  range.type = 'range';
  range.min = '0';
  range.max = '100';
  range.step = '0.1';
  range.value = '50';
  range.setAttribute('aria-label', `${before.label}와 ${after.label} 견주기`);
  const move = () => box.style.setProperty('--cut', `${range.value}%`);
  range.addEventListener('input', move);
  move();
  box.append(picture(after), top, el('i', 'tp-line'), el('span', 'tp-tag tp-tag-before', before.label), el('span', 'tp-tag tp-tag-after', after.label), range);
  return box;
}

/** 단계 그림: 견주기 → (단추) → 그 단계를 실제로 그리는 장면. 한 번에 한 장면만 돌린다 */
class StageFigure {
  private static open: StageFigure | null = null;
  readonly root = el('figure', 'tp-figure');
  private readonly screen = el('div', 'tp-screen');
  private readonly still: HTMLElement;
  private readonly buttons: { readonly shot: TechShot; readonly button: HTMLButtonElement }[] = [];
  private readonly hint = el('span', 'tp-hint', '화면을 누르면 WASD와 마우스로 움직입니다. Esc로 멈춥니다.');
  private live: string | null = null;

  constructor(
    private readonly content: string,
    stage: TechStage,
  ) {
    this.still = stage.before ? compare(stage.before, stage.after) : picture(stage.after);
    this.screen.append(this.still);
    this.root.append(this.screen);
    if (stage.buffers) {
      const row = el('div', 'tp-buffers');
      for (const shot of stage.buffers) row.append(picture(shot), el('div', 'tp-buffer-side', el('strong', undefined, shot.label), this.button(shot)));
      this.root.append(row);
    }
    this.screen.after(el('div', 'tp-live-row', this.hint, this.button(stage.after)));
  }

  private button(shot: TechShot): HTMLButtonElement {
    const button = el('button', 'tp-live-button');
    button.type = 'button';
    button.addEventListener('click', () => this.show(this.live === shot.stage ? null : shot.stage));
    this.buttons.push({ shot, button });
    this.label();
    return button;
  }

  private label(): void {
    this.hint.hidden = this.live === null;
    for (const { shot, button } of this.buttons) {
      button.textContent = this.live === shot.stage ? '그림으로 돌아가기' : '직접 둘러보기';
      button.setAttribute('aria-pressed', String(this.live === shot.stage));
    }
  }

  private show(stage: string | null): void {
    if (stage !== null && StageFigure.open !== this) StageFigure.open?.show(null);
    StageFigure.open = stage === null ? null : this;
    this.live = stage;
    if (stage === null) this.screen.replaceChildren(this.still);
    else {
      const frame = el('iframe', 'tp-live');
      frame.title = '실시간 렌더링';
      frame.allow = 'fullscreen';
      frame.src = `${contentHref(this.content)}&stage=${stage}&profile=0`;
      this.screen.replaceChildren(frame);
      this.screen.scrollIntoView({ block: 'nearest' });
    }
    this.label();
  }
}

function why({ title, text, formula, symbols }: TechWhy): HTMLElement {
  const box = el('div', 'tp-why', el('h3', undefined, title));
  if (formula) box.append(el('div', 'tp-formula', ...formula.map((tex) => mathElement(tex, 'block'))));
  if (symbols) {
    const body = el('tbody');
    for (const s of symbols) body.append(el('tr', undefined, el('td', undefined, mathElement(s.tex, 'inline')), el('td', undefined, el('code', undefined, s.code)), el('td', undefined, s.means)));
    const head = el('thead', undefined, el('tr', undefined, ...['기호', '코드', '뜻'].map((t) => el('th', undefined, t))));
    box.append(el('table', 'tp-symbols', head, body));
  }
  box.append(...text.map((t) => el('p', undefined, t)));
  return box;
}

function code(excerpt: TechExcerpt, repository: string): HTMLElement {
  const { code: text, first, last } = takeExcerpt(excerpt);
  const { path } = excerpt.source;
  const body = el('code');
  for (const token of highlight(text)) body.append(token.kind === 'plain' ? token.text : el('span', `tk-${token.kind}`, token.text));
  const pre = el('pre', undefined, body);
  pre.tabIndex = 0;
  return el('div', 'tp-code', el('p', undefined, excerpt.note), pre, link(`${repository}/${path}#L${first}-L${last}`, `${path} ${first}~${last}줄`));
}

const reference = (r: TechReference): HTMLElement => el('li', undefined, link(r.url, r.title), el('span', 'tp-by', r.by), el('span', 'tp-about', r.about));

function stageSection(page: TechPage, stage: TechStage, number: number, options: TechPageOptions): HTMLElement {
  const text = el('div', 'tp-text', el('h2', undefined, el('span', 'tp-number', String(number)), stage.title), ...stage.text.map((t) => el('p', undefined, t)));
  if (stage.used?.length) text.append(el('h3', undefined, '참고한 자료'), el('ul', 'tp-refs', ...stage.used.map(reference)));
  if (stage.related?.length) text.append(el('h3', undefined, '관련 자료'), el('ul', 'tp-refs', ...stage.related.map(reference)));
  const work = el('div', 'tp-work', new StageFigure(page.content, stage).root, ...stage.why.map(why), ...stage.code.map((c) => code(c, options.repository)));
  const section = el('section', 'tp-stage', text, work);
  section.id = stage.id;
  return section;
}

/** 여러 단계에 나온 자료를 한 번씩만 */
const collect = (page: TechPage, key: 'used' | 'related'): TechReference[] => [...new Map(page.stages.flatMap((s) => s[key] ?? []).map((r) => [r.url, r])).values()];

/** 기술 페이지를 `host`에 그린다. 캔버스도 GPU도 쓰지 않는 문서이고, 장면은 "직접 둘러보기"를 누를 때만 iframe으로 연다 */
export function openTechPage(host: HTMLElement, page: TechPage, options: TechPageOptions): void {
  document.title = `${page.title} 렌더링 해설 | 8 Square Studio`;
  const root = el('main', 'tp-page');
  root.id = 'tech';
  const nav = el('nav', 'tp-nav', link('./', '8 Square Studio', false), link(contentHref(page.content), `${page.title} 열기`, false));

  const strip = el('ol', 'tp-strip');
  page.stages.forEach((stage, i) => {
    const a = link(`#${stage.id}`, '', false);
    const img = picture(stage.after, false);
    img.alt = '';
    a.append(img, el('span', undefined, `${i + 1}. ${stage.title}`));
    strip.append(el('li', undefined, a));
  });
  const cover = el('div', 'tp-cover', picture(page.cover, false));
  const head = el('header', 'tp-head', el('h1', undefined, page.title), el('div', 'tp-intro', ...page.intro.map((t) => el('p', undefined, t))));

  const sources = el('section', 'tp-sources');
  sources.id = 'references';
  const list = (title: string, note: string, refs: readonly TechReference[]) => {
    if (refs.length > 0) sources.append(el('div', undefined, el('h2', undefined, title), el('p', undefined, note), el('ul', 'tp-refs', ...refs.map(reference))));
  };
  list('참고한 자료', '구현하면서 식이나 코드를 따온 기록이 저장소에 남아 있는 자료입니다.', collect(page, 'used'));
  list('관련 자료', '같은 기법을 다룬 자료입니다. 구현할 때 참고했다는 기록은 없습니다.', collect(page, 'related'));
  const credits = el('ul', 'tp-refs');
  for (const c of page.credits) credits.append(el('li', undefined, link(c.url, c.title), el('span', 'tp-by', c.author), el('span', 'tp-about', '라이선스: ', link(c.license.url, c.license.name))));
  sources.append(el('div', undefined, el('h2', undefined, '모델 출처와 라이선스'), credits));

  root.append(nav, head, cover, strip, ...page.stages.map((stage, i) => stageSection(page, stage, i + 1, options)), sources);
  host.append(root);
  // 주소의 #단계로 바로 연다 (문서를 다 지은 뒤라야 자리가 있다)
  if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
