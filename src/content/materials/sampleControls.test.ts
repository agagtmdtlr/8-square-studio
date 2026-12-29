import { describe, expect, it } from 'vitest';
import { SampleControls, type SampleTarget } from './sampleControls';

/** 왼쪽 100픽셀 안은 샘플 0, 그 밖은 빈 곳인 화면 */
function setup() {
  const log: string[] = [];
  const canvas = Object.assign(new EventTarget(), { style: {} as Record<string, string>, setPointerCapture() {} });
  const target: SampleTarget = {
    hit: (x) => (x < 100 ? 0 : null),
    press: (index) => log.push(`press ${index}`),
    grab: (index) => log.push(`grab ${index}`),
    drag: (dx, dy) => log.push(`drag ${dx},${dy}`),
    release: (vx) => log.push(`release ${Math.sign(Math.round(vx))}`),
    doubleTap: (index) => log.push(`double ${index}`),
    pressable: () => false,
  };
  const controls = new SampleControls(canvas as unknown as HTMLCanvasElement, target);
  const send = (type: string, clientX: number, clientY: number, time: number, pointerId = 1) => {
    const event = new Event(type);
    for (const [key, value] of Object.entries({ button: 0, clientX, clientY, pointerId, pointerType: 'mouse', timeStamp: time })) Object.defineProperty(event, key, { value });
    canvas.dispatchEvent(event);
  };
  return { log, canvas, controls, send };
}

describe('재질 격자의 포인터 조작', () => {
  it('샘플 위에서 끌면 그 샘플을, 빈 곳에서 끌면 모두를 잡는다', () => {
    const { log, send } = setup();
    send('pointerdown', 50, 50, 0);
    send('pointermove', 70, 50, 16);
    send('pointerup', 70, 50, 20);
    send('pointerdown', 200, 50, 1000);
    send('pointermove', 180, 50, 1016);
    send('pointerup', 180, 50, 1020);
    expect(log).toEqual(['press 0', 'grab 0', 'drag 20,0', 'release 1', 'press null', 'grab null', 'drag -20,0', 'release -1']);
  });

  it('조금만 움직이면 누르기고, 멈췄다 놓으면 힘이 없다', () => {
    const { log, send } = setup();
    send('pointerdown', 50, 50, 0);
    send('pointermove', 53, 50, 10);
    send('pointerup', 53, 50, 20);
    send('pointerdown', 50, 50, 2000);
    send('pointermove', 80, 50, 2016);
    send('pointerup', 80, 50, 2300);
    expect(log).toEqual(['press 0', 'press 0', 'grab 0', 'drag 30,0', 'release 0']);
  });

  it('같은 곳을 잇달아 두 번 누르면 한 번만 알린다', () => {
    const { log, send } = setup();
    for (const t of [0, 200, 400]) {
      send('pointerdown', 50, 50, t);
      send('pointerup', 50, 50, t + 50);
    }
    expect(log.filter((line) => line.startsWith('double'))).toEqual(['double 0']);
  });

  it('둘째 손가락은 받지 않고, 치우면 듣지 않는다', () => {
    const { log, canvas, controls, send } = setup();
    expect(canvas.style.touchAction).toBe('none');
    send('pointerdown', 50, 50, 0);
    send('pointerdown', 60, 50, 5, 2);
    send('pointermove', 90, 50, 10, 2);
    expect(log).toEqual(['press 0']);
    controls.dispose();
    send('pointermove', 90, 50, 20);
    expect(log).toEqual(['press 0']);
    expect(canvas.style.touchAction).toBe('');
  });
});
