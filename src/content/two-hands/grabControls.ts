import type { ArmSide } from '../../lib/arms';
import type { RuntimeContext } from '../../runtime/content';

/** 마우스 단추 → 손 (0 왼쪽, 2 오른쪽) */
const BUTTONS: Readonly<Record<number, ArmSide>> = { 0: 'left', 2: 'right' };

/** 어느 손을 뻗고 있는지 읽는다: 마우스 왼쪽·오른쪽 단추, 또는 Q·E */
export class GrabControls {
  private readonly held = new Set<ArmSide>();
  private readonly abort = new AbortController();

  constructor(private readonly ctx: Pick<RuntimeContext, 'canvas' | 'session' | 'input'>) {
    const { canvas, session } = ctx;
    const signal = this.abort.signal;
    canvas.addEventListener('pointerdown', (event) => event.pointerType === 'mouse' && this.press(event.button), { signal });
    // 단추 하나를 누른 채 다른 단추를 누르면 pointerdown이 오지 않는다
    canvas.addEventListener('mousedown', (event) => this.press(event.button), { signal });
    window.addEventListener('mouseup', (event) => this.held.delete(BUTTONS[event.button]), { signal });
    window.addEventListener('blur', () => this.held.clear(), { signal });
    canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
    signal.addEventListener('abort', session.subscribe((phase) => phase !== 'playing' && this.held.clear()));
  }

  read(): Record<ArmSide, boolean> {
    const { input } = this.ctx;
    return { left: this.held.has('left') || input.isDown('KeyQ'), right: this.held.has('right') || input.isDown('KeyE') };
  }

  dispose(): void {
    this.abort.abort();
  }

  private press(button: number): void {
    const side = BUTTONS[button];
    if (side && this.ctx.session.playing) this.held.add(side);
  }
}
