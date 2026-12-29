import type { PlaySession } from '../../runtime/session';
import { frameShare } from './shots';
import './cuts.css';

/** 나란히 견주는 컷의 수. 더 남기면 가장 오래된 것이 빠진다 */
export const MAX_CUTS = 4;
/** 남긴 컷의 가로 크기 (px) */
const CUT_WIDTH = 1280;

/** 캔버스에서 16:9 틀이 차지하는 칸 (픽셀) */
export function cutArea(width: number, height: number): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  const share = frameShare(width / Math.max(1, height));
  const [w, h] = [Math.round(width * share.width), Math.round(height * share.height)];
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), width: w, height: h };
}

/** 컷 하나: 찍은 그림과 무엇으로 찍었는지 */
export interface Cut {
  readonly image: string;
  readonly title: string;
  readonly note: string;
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
};

/**
 * 컷 견주기 (docs/content/interviewStudio.md "조합과 견주기"): 남긴 컷을 위쪽에 작게 늘어놓고, 펼치면 나란히 크게 본다.
 * 그림만 들고 있고 스튜디오를 되돌리지는 않는다. 새로 고치면 사라진다.
 */
export class CutBoard {
  private cuts: readonly Cut[] = [];
  private readonly strip = make('button', 'studio-strip');
  private readonly board = make('div', 'studio-board');
  private readonly grid = make('div', 'studio-board-grid');
  private readonly stop: () => void;
  private opened = false;
  private visible = true;

  constructor(private readonly session: PlaySession, private readonly canvas: HTMLCanvasElement) {
    this.strip.type = 'button';
    this.strip.title = '컷 나란히 보기 (X)';
    this.strip.setAttribute('aria-label', '컷 나란히 보기');
    this.strip.addEventListener('click', () => {
      this.strip.blur();
      this.open(true);
    });
    const head = make('div', 'studio-board-head');
    head.append(make('strong', '', '컷 견주기'), this.button('모두 지우기', () => this.clear()), this.button('닫기', () => this.open(false)));
    this.board.setAttribute('role', 'dialog');
    this.board.setAttribute('aria-label', '컷 견주기');
    this.board.append(head, this.grid);
    document.body.append(this.strip, this.board);
    this.stop = session.subscribe(() => this.refresh());
    this.refresh();
  }

  get isOpen(): boolean {
    return this.opened;
  }

  /** 펼치거나 접는다. 남긴 컷이 없으면 펼치지 않는다 */
  open(on: boolean): void {
    this.opened = on && this.cuts.length > 0;
    this.refresh();
  }

  /** 글자를 숨기면 작은 컷도 숨는다 */
  show(visible: boolean): void {
    this.visible = visible;
    this.refresh();
  }

  /**
   * 지금 화면을 컷으로 남긴다. WebGPU 캔버스는 그린 그 프레임 안에서만 읽을 수 있다:
   * 키나 단추에서 건 프레임 요청은 콘텐츠가 그린 뒤에 돈다.
   */
  take(info: Omit<Cut, 'image'>): void {
    requestAnimationFrame(() => {
      const { canvas } = this;
      const area = cutArea(canvas.width, canvas.height);
      const out = document.createElement('canvas');
      out.width = Math.min(CUT_WIDTH, area.width);
      out.height = Math.round((out.width * 9) / 16);
      const context = out.getContext('2d');
      if (!context) return;
      context.drawImage(canvas, area.x, area.y, area.width, area.height, 0, 0, out.width, out.height);
      this.cuts = [...this.cuts, { ...info, image: out.toDataURL('image/jpeg', 0.9) }].slice(-MAX_CUTS);
      this.draw();
    });
  }

  dispose(): void {
    this.stop();
    this.strip.remove();
    this.board.remove();
  }

  private clear(): void {
    this.cuts = [];
    this.draw();
  }

  private button(text: string, press: () => void): HTMLButtonElement {
    const element = make('button', 'studio-board-button', text);
    element.type = 'button';
    element.addEventListener('click', () => {
      press();
      // 단추가 초점을 잡고 있으면 키가 단추로 간다
      element.blur();
    });
    return element;
  }

  private image(cut: Cut): HTMLImageElement {
    const image = document.createElement('img');
    image.src = cut.image;
    image.alt = `${cut.title}. ${cut.note}`;
    image.draggable = false;
    return image;
  }

  /** 컷이 바뀌었을 때만 다시 그린다 */
  private draw(): void {
    this.strip.replaceChildren(...this.cuts.map((cut) => this.image(cut)));
    this.grid.dataset.count = String(this.cuts.length);
    this.grid.replaceChildren(
      ...this.cuts.map((cut) => {
        const figure = make('figure', 'studio-cut');
        const caption = document.createElement('figcaption');
        const words = make('div', 'studio-cut-words');
        words.append(make('strong', '', cut.title), make('span', '', cut.note));
        caption.append(
          words,
          this.button('지우기', () => {
            this.cuts = this.cuts.filter((c) => c !== cut);
            this.draw();
          }),
        );
        figure.append(this.image(cut), caption);
        return figure;
      }),
    );
    this.refresh();
  }

  private refresh(): void {
    if (this.cuts.length === 0) this.opened = false;
    const { playing } = this.session;
    this.strip.hidden = !playing || !this.visible || this.opened || this.cuts.length === 0;
    this.board.hidden = !playing || !this.opened;
  }
}
