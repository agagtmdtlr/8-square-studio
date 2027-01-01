import type { RuntimeContext } from '../../runtime/content';
import type { Tap } from '../../runtime/controls/pointerControls';

/**
 * 수조를 만지는 포인터 (docs/content/squareSea.md "놀이"). 포인터를 잠그지 않고 왼쪽·오른쪽 단추를 나눠 받는다:
 * 누르고 있는 단추와 자리, 그사이 끈 양, 바퀴. 오른쪽으로 끌 수 있게 캔버스의 오른쪽 클릭 메뉴를 막는다. 플레이 중일 때만 받는다.
 */
export class TankPointer {
  private held: { readonly id: number; readonly button: 0 | 2; x: number; y: number } | null = null;
  private at: Tap = { x: 0, y: 0 };
  private moved = { dragX: 0, dragY: 0, wheel: 0 };
  private readonly abort = new AbortController();

  constructor(private readonly ctx: Pick<RuntimeContext, 'canvas' | 'session'>) {
    const { canvas, session } = ctx;
    const signal = this.abort.signal;
    const place = (event: PointerEvent): Tap => {
      const box = canvas.getBoundingClientRect();
      return { x: ((event.clientX - box.left) / box.width) * 2 - 1, y: 1 - ((event.clientY - box.top) / box.height) * 2 };
    };
    canvas.addEventListener('pointerdown', (event) => {
      if ((event.button !== 0 && event.button !== 2) || !session.playing || this.held) return;
      this.held = { id: event.pointerId, button: event.button, x: event.clientX, y: event.clientY };
      this.at = place(event);
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* 잡지 못해도 캔버스 안에서는 끌 수 있다 */
      }
    }, { signal });
    canvas.addEventListener('pointermove', (event) => {
      const held = this.held;
      if (held?.id !== event.pointerId) return;
      this.at = place(event);
      this.moved.dragX += event.clientX - held.x;
      this.moved.dragY += event.clientY - held.y;
      held.x = event.clientX;
      held.y = event.clientY;
    }, { signal });
    const release = (event: PointerEvent) => {
      if (this.held?.id === event.pointerId) this.held = null;
    };
    canvas.addEventListener('pointerup', release, { signal });
    canvas.addEventListener('pointercancel', release, { signal });
    canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      if (session.playing) this.moved.wheel += event.deltaY * (event.deltaMode === 1 ? 33 : 1);
    }, { signal, passive: false });
  }

  /** 누르고 있는 단추와 가리키는 자리 (정규 장치 좌표). 누르지 않았거나 멈췄으면 `null` */
  get press(): { readonly button: 0 | 2; readonly at: Tap } | null {
    return this.held && this.ctx.session.playing ? { button: this.held.button, at: this.at } : null;
  }

  /** 지난번에 읽은 뒤 끌고 굴린 양. 읽으면 비운다 */
  read(): { readonly dragX: number; readonly dragY: number; readonly wheel: number } {
    const moved = this.moved;
    this.moved = { dragX: 0, dragY: 0, wheel: 0 };
    return moved;
  }

  dispose(): void {
    this.abort.abort();
  }
}
