/** 휠 한 칸으로 치는 굴림 (기기 픽셀). 보통 마우스의 한 칸은 100~120이다 */
const NOTCH_PIXELS = 100;
/** `deltaMode`가 줄·쪽일 때 하나를 픽셀로 */
const LINE_PIXELS = 100 / 3;
const PAGE_PIXELS = NOTCH_PIXELS;
/** 이만큼 쉬면 모으던 굴림을 버린다 (밀리초) */
const REST_MS = 250;

/**
 * 휠 굴림을 칸 수로 센다. 한 칸이면 바로 1을 내고, 잘게 여러 번 오는 굴림(트랙패드, 매끄러운 휠)은 한 칸이 찰 때까지 모은다.
 * DOM에 의존하지 않는다.
 */
export class WheelNotches {
  private rolled = 0;
  private last = -Infinity;

  /**
   * 굴림 하나를 더하고 새로 찬 칸 수를 낸다 (아래로 굴리면 +). 크롬은 픽셀 굴림을 화면 배율로 나눠 주므로
   * (배율 200%에서 한 칸이 50) `pixelRatio`를 곱해 되돌린다.
   */
  add(event: { readonly deltaY: number; readonly deltaMode: number; readonly timeStamp: number }, pixelRatio = 1): number {
    const pixels = event.deltaY * (event.deltaMode === 1 ? LINE_PIXELS : event.deltaMode === 2 ? PAGE_PIXELS : pixelRatio);
    if (event.timeStamp - this.last > REST_MS || pixels * this.rolled < 0) this.rolled = 0;
    this.last = event.timeStamp;
    this.rolled += pixels;
    // 나눗셈 끝수로 99.999…가 된 것도 한 칸이다
    const notches = Math.trunc(this.rolled / NOTCH_PIXELS + Math.sign(this.rolled) * 1e-6);
    this.rolled -= notches * NOTCH_PIXELS;
    return notches;
  }
}
