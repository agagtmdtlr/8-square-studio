import { RAMP } from './graphics/gpu/simView.wgsl';
import type { SimView } from './graphics/gpu/simView';
import { TANK_CELLS } from './tank';

const toSrgb = (c: number): number => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
const GRADIENT = `linear-gradient(90deg, ${RAMP.map((c) => `rgb(${c.map(toSrgb).join(' ')})`).join(', ')})`;
const BUTTON = 'padding:4px 10px;border:1px solid rgb(255 255 255 / .5);border-radius:4px;background:none;color:inherit;font:inherit;cursor:pointer';

/** 시뮬레이션 보기의 판: 색의 뜻, 보는 층, 멈추고 한 걸음씩 넘기기 (docs/content/squareSea.md "시뮬레이션 보기") */
export class SimPanel {
  paused = false;
  private owed = 0;
  private readonly root = document.createElement('div');

  constructor(view: SimView) {
    const { info } = view;
    const { root } = this;
    root.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:50;display:grid;gap:8px;width:250px;padding:10px 12px;border-radius:4px;background:rgb(8 12 20 / .82);color:#fff;font:13px/1.45 system-ui,sans-serif';
    const title = document.createElement('strong');
    title.textContent = info.title;
    const bar = document.createElement('div');
    bar.style.cssText = `height:10px;border-radius:2px;background:${GRADIENT}`;
    const ends = document.createElement('div');
    ends.style.cssText = 'display:flex;justify-content:space-between;margin-top:-4px';
    ends.append(...[info.low, `${info.high} 이상`].map((text) => Object.assign(document.createElement('span'), { textContent: text })));
    root.append(title, bar, ends);
    if (info.layer) {
      const label = document.createElement('label');
      label.style.cssText = 'display:grid;gap:2px';
      const text = document.createElement('span');
      const range = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: String(TANK_CELLS[2] - 1), step: '1', value: String(view.layer) });
      const show = () => {
        view.layer = Number(range.value);
        text.textContent = `보는 층: z = ${range.value} (0은 뒤, ${range.max}는 앞)`;
      };
      range.addEventListener('input', show);
      show();
      label.append(text, range);
      root.append(label);
    }
    const buttons = document.createElement('div');
    buttons.style.cssText = 'display:flex;gap:8px';
    const button = (text: string, press: () => void): HTMLButtonElement => {
      const made = Object.assign(document.createElement('button'), { type: 'button', textContent: text });
      made.style.cssText = BUTTON;
      made.addEventListener('click', press);
      buttons.append(made);
      return made;
    };
    const pause = button('멈추기', () => this.pause(!this.paused, pause));
    button('한 걸음', () => {
      this.pause(true, pause);
      this.owed++;
    });
    root.append(buttons);
    document.body.append(root);
  }

  private pause(on: boolean, button: HTMLButtonElement): void {
    this.paused = on;
    button.textContent = on ? '이어서' : '멈추기';
  }

  /** 멈춘 동안 누른 걸음 수. 읽으면 비운다 */
  takeSteps(): number {
    const steps = this.owed;
    this.owed = 0;
    return steps;
  }

  dispose(): void {
    this.root.remove();
  }
}
