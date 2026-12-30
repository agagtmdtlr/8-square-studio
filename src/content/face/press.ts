import type { RuntimeContext } from '../../runtime/content';
import type { Tap } from '../../runtime/controls/pointerControls';

/** 가리키는 자리와 누름을 읽는 조작 모듈 (docs/content/face.md "놀이"). 플레이 중에만 누름을 받는다. */
export class FacePointer {
  /** 가리키는 자리 (정규 장치 좌표). 화면을 벗어나면 `null` */
  hover: Tap | null = null;
  /** 왼쪽 단추로 누르기 시작한 자리. 누르지 않으면 `null` */
  start: Tap | null = null;
  private id = -1;
  private readonly abort = new AbortController();

  constructor({ canvas, session }: Pick<RuntimeContext, 'canvas' | 'session'>) {
    const signal = this.abort.signal;
    const at = (event: PointerEvent): Tap => {
      const box = canvas.getBoundingClientRect();
      return { x: ((event.clientX - box.left) / box.width) * 2 - 1, y: 1 - ((event.clientY - box.top) / box.height) * 2 };
    };
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !session.playing || this.start) return;
      this.id = event.pointerId;
      this.hover = this.start = at(event);
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* 잡지 못해도 캔버스 안에서는 끌 수 있다 */
      }
    }, { signal });
    canvas.addEventListener('pointermove', (event) => (this.hover = at(event)), { signal });
    const release = (event: PointerEvent) => {
      if (event.pointerId === this.id) this.clear();
    };
    canvas.addEventListener('pointerup', release, { signal });
    canvas.addEventListener('pointercancel', release, { signal });
    canvas.addEventListener('pointerleave', () => {
      if (!this.start) this.hover = null;
    }, { signal });
  }

  clear(): void {
    this.start = null;
    this.id = -1;
  }

  dispose(): void {
    this.abort.abort();
  }
}
