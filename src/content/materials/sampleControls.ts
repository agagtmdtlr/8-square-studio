/** 끌기·누르기를 받는 쪽. 번호는 누른 샘플이고, 빈 곳이면 null */
export interface SampleTarget {
  /** 화면 점(CSS 픽셀)에 있는 샘플 */
  hit(clientX: number, clientY: number): number | null;
  /** 누르는 순간 (끌기가 될지 아직 모른다) */
  press(index: number | null, clientX: number, clientY: number): void;
  /** 끌기 시작 */
  grab(index: number | null): void;
  drag(dx: number, dy: number): void;
  /** 끌기 끝. 놓는 순간의 빠르기 (CSS 픽셀/초) */
  release(vx: number, vy: number): void;
  /** 같은 것을 두 번 눌렀다 */
  doubleTap(index: number | null): void;
  /** 올려 둔 샘플이 눌러 볼 수 있는지 (커서 모양) */
  pressable(index: number): boolean;
}

/** 이보다 많이 움직이면 누르기가 아니라 끌기다 (CSS 픽셀, 공용 `PointerControls`와 같다) */
const TAP_SLOP = 5;
/** 두 번 누르기로 치는 간격 (ms) */
const DOUBLE_TAP = 350;
/** 놓기 전에 이만큼 멈춰 있었으면 힘 없이 놓은 것이다 (ms) */
const STILL = 80;
/** 끄는 빠르기를 고르게 하는 시간 (ms) */
const SMOOTH = 40;

/**
 * 재질 격자의 포인터 조작 (docs/content/materials.md "돌려 보기"). 마우스와 한 손가락이 같다.
 * 이 씬은 시작 화면이 없어 놀이 상태가 `ready`에 머무르므로, 플레이 중에만 받는 공용 `PointerControls` 대신 캔버스에서 바로 받는다.
 */
export class SampleControls {
  private readonly abort = new AbortController();
  private active: { id: number; index: number | null; x: number; y: number; moved: number; time: number; vx: number; vy: number } | null = null;
  private lastTap: { index: number | null; time: number } | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly target: SampleTarget,
  ) {
    const signal = this.abort.signal;
    // 손가락 끌기를 브라우저의 화면 밀기로 빼앗기지 않게
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', (event) => this.down(event), { signal });
    canvas.addEventListener('pointermove', (event) => this.move(event), { signal });
    canvas.addEventListener('pointerup', (event) => this.up(event, true), { signal });
    canvas.addEventListener('pointercancel', (event) => this.up(event, false), { signal });
  }

  dispose(): void {
    this.abort.abort();
    if (this.active && this.active.moved > TAP_SLOP) this.target.release(0, 0);
    this.active = null;
    this.canvas.style.touchAction = '';
    this.canvas.style.cursor = '';
  }

  private down(event: PointerEvent): void {
    // 둘째 손가락은 받지 않는다
    if (event.button !== 0 || this.active) return;
    const index = this.target.hit(event.clientX, event.clientY);
    this.active = { id: event.pointerId, index, x: event.clientX, y: event.clientY, moved: 0, time: event.timeStamp, vx: 0, vy: 0 };
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      /* 이미 사라진 포인터: 잡지 못해도 캔버스 안에서는 끌 수 있다 */
    }
    this.target.press(index, event.clientX, event.clientY);
  }

  private move(event: PointerEvent): void {
    const active = this.active;
    if (!active) {
      if (event.pointerType === 'mouse') this.hover(event);
      return;
    }
    if (active.id !== event.pointerId) return;
    const dx = event.clientX - active.x;
    const dy = event.clientY - active.y;
    if (dx === 0 && dy === 0) return;
    const elapsed = Math.max(1, event.timeStamp - active.time);
    const blend = 1 - Math.exp(-elapsed / SMOOTH);
    active.vx += ((dx / elapsed) * 1000 - active.vx) * blend;
    active.vy += ((dy / elapsed) * 1000 - active.vy) * blend;
    active.x = event.clientX;
    active.y = event.clientY;
    active.time = event.timeStamp;
    const dragging = active.moved > TAP_SLOP;
    active.moved += Math.abs(dx) + Math.abs(dy);
    if (active.moved <= TAP_SLOP) return;
    if (!dragging) {
      this.target.grab(active.index);
      this.canvas.style.cursor = 'grabbing';
    }
    this.target.drag(dx, dy);
  }

  private up(event: PointerEvent, finished: boolean): void {
    const active = this.active;
    if (active?.id !== event.pointerId) return;
    this.active = null;
    if (active.moved > TAP_SLOP) {
      const still = !finished || event.timeStamp - active.time > STILL;
      this.target.release(still ? 0 : active.vx, still ? 0 : active.vy);
      this.lastTap = null;
    } else if (finished) {
      const double = this.lastTap && this.lastTap.index === active.index && event.timeStamp - this.lastTap.time < DOUBLE_TAP;
      this.lastTap = double ? null : { index: active.index, time: event.timeStamp };
      if (double) this.target.doubleTap(active.index);
    }
    if (event.pointerType === 'mouse') this.hover(event);
  }

  private hover(event: PointerEvent): void {
    const index = this.target.hit(event.clientX, event.clientY);
    this.canvas.style.cursor = index === null ? '' : this.target.pressable(index) ? 'pointer' : 'grab';
  }
}
