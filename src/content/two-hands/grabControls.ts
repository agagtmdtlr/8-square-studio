import type { ArmSide } from '../../lib/arms';
import type { RuntimeContext } from '../../runtime/content';

/** 마우스 단추 → 손 (0 왼쪽, 2 오른쪽) */
const BUTTONS: Readonly<Record<number, ArmSide>> = { 0: 'left', 2: 'right' };

/** 휠 한 칸의 `deltaY` (픽셀)와 한 줄의 픽셀 수 */
const NOTCH = 100;
const LINE = 100 / 3;

/** 휠 이벤트들을 칸 수로 센다. 위로 굴리면 +. 터치패드처럼 잘게 오는 값은 한 칸이 될 때까지 모은다 */
export class WheelNotches {
  private rest = 0;
  private count = 0;

  add(deltaY: number, deltaMode: number): void {
    const turned = -(deltaMode === 1 ? deltaY * LINE : deltaY) / NOTCH;
    // 화면 배율에 따라 한 칸이 정확히 100이 아니다
    if (Math.abs(turned) >= 0.5) {
      this.count += Math.sign(turned) * Math.max(1, Math.round(Math.abs(turned)));
      this.rest = 0;
      return;
    }
    this.rest += turned;
    const whole = Math.trunc(this.rest);
    this.count += whole;
    this.rest -= whole;
  }

  /** 지난번 뒤로 굴린 칸 수 */
  take(): number {
    const count = this.count;
    this.count = 0;
    return count;
  }
}

/** 어느 손을 뻗고 있는지와 휠을 읽는다: 마우스 왼쪽·오른쪽 단추. Q·E는 다른 씬에서 내려가고 올라가는 키라 쓰지 않는다 (2027-01-01 사용자 의견) */
export class GrabControls {
  private readonly held = new Set<ArmSide>();
  private readonly wheel = new WheelNotches();
  private readonly abort = new AbortController();

  constructor(private readonly ctx: Pick<RuntimeContext, 'canvas' | 'session'>) {
    const { canvas, session } = ctx;
    const signal = this.abort.signal;
    canvas.addEventListener('pointerdown', (event) => event.pointerType === 'mouse' && this.press(event.button), { signal });
    // 단추 하나를 누른 채 다른 단추를 누르면 pointerdown이 오지 않는다
    canvas.addEventListener('mousedown', (event) => this.press(event.button), { signal });
    window.addEventListener('mouseup', (event) => this.held.delete(BUTTONS[event.button]), { signal });
    window.addEventListener('blur', () => this.held.clear(), { signal });
    canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
    canvas.addEventListener('wheel', (event) => {
      if (!session.playing) return;
      event.preventDefault();
      this.wheel.add(event.deltaY, event.deltaMode);
    }, { signal, passive: false });
    signal.addEventListener('abort', session.subscribe((phase) => phase !== 'playing' && this.held.clear()));
  }

  read(): Record<ArmSide, boolean> {
    return { left: this.held.has('left'), right: this.held.has('right') };
  }

  /** 지난번 뒤로 굴린 휠의 칸 수 (위로 굴리면 +) */
  notches(): number {
    return this.wheel.take();
  }

  dispose(): void {
    this.abort.abort();
  }

  private press(button: number): void {
    const side = BUTTONS[button];
    if (side && this.ctx.session.playing) this.held.add(side);
  }
}
