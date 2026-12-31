import type { PlaySession } from '../../runtime/session';
import { FIRST_HOUR, HOUR_STEP, hourText, LAST_HOUR, type Daytime } from './objects/daytime';
import { RAIN_STEP, type Weather } from './objects/weather';

const SUN = '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>';
const RAIN = '<path d="M7 14.5a4 4 0 0 1 .3-8 5.2 5.2 0 0 1 9.9 1.2 3.5 3.5 0 0 1-.2 6.8zM8.5 17.5l-1 3M12.5 17.5l-1 3M16.5 17.5l-1 3"/>';
const SUNRISE = '<path d="M3 18.5h18M7 15a5 5 0 0 1 10 0M12 3v5M9.5 5.5 12 3l2.5 2.5M4 12l1.6.8M20 12l-1.6.8"/>';
const SUNSET = '<path d="M3 18.5h18M7 15a5 5 0 0 1 10 0M12 3v5M9.5 5.5 12 8l2.5-2.5M4 12l1.6.8M20 12l-1.6.8"/>';
const icon = (paths: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;

/**
 * 하늘 조절 막대: 화면 아래 가운데의 아침 ─ 시각 ─ 저녁, 해(맑음) ─ 막대 ─ 비. 시작·멈춤 화면에서 끌거나 아이콘을 누르고,
 * 플레이 중(포인터가 잠김)에는 R로 맑음 ⇄ 비, 마우스 휠이나 [ ]로 세기를, , .로 해의 시각을 바꾼다. 플레이 중에는 바꿀 때만 잠깐 또렷하다.
 */
export class WeatherBar {
  private readonly bar = document.createElement('div');
  private readonly range = document.createElement('input');
  private readonly hours = document.createElement('input');
  private readonly clock = document.createElement('output');
  private readonly stops: (() => void)[] = [];
  private glow: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly weather: Weather,
    private readonly daytime: Daytime,
    private readonly session: PlaySession,
  ) {
    this.bar.className = 'weather-bar';
    this.bar.setAttribute('role', 'group');
    this.bar.setAttribute('aria-label', '해와 날씨');
    const morning = this.button('아침', SUNRISE, () => (daytime.target = 7));
    const evening = this.button('해 질 녘', SUNSET, () => (daytime.target = 17.25));
    this.hours.type = 'range';
    this.hours.min = String(FIRST_HOUR);
    this.hours.max = String(LAST_HOUR);
    this.hours.step = '0.01';
    this.hours.setAttribute('aria-label', '해의 시각');
    this.hours.addEventListener('input', () => (daytime.target = Number(this.hours.value)));
    const line = document.createElement('i');
    const clear = this.button('맑음', SUN, () => (weather.target = 0));
    const rain = this.button('비', RAIN, () => {
      if (weather.target === 0) weather.toggle();
    });
    this.range.type = 'range';
    this.range.min = '0';
    this.range.max = '1';
    this.range.step = '0.01';
    this.range.setAttribute('aria-label', '비의 세기');
    this.range.addEventListener('input', () => (weather.target = Number(this.range.value)));
    this.bar.append(morning, this.hours, evening, this.clock, line, clear, this.range, rain);
    document.body.append(this.bar);

    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !session.playing) return;
      if (event.code === 'KeyR' && !event.repeat) weather.toggle();
      else if (event.code === 'BracketRight') weather.target += RAIN_STEP;
      else if (event.code === 'BracketLeft') weather.target -= RAIN_STEP;
      else if (event.code === 'Period') daytime.target += HOUR_STEP;
      else if (event.code === 'Comma') daytime.target -= HOUR_STEP;
    };
    const onWheel = (event: WheelEvent) => {
      if (session.playing && !event.ctrlKey && event.deltaY !== 0) weather.target -= Math.sign(event.deltaY) * RAIN_STEP * 0.5;
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('wheel', onWheel, { passive: true });
    this.stops.push(
      () => window.removeEventListener('keydown', onKey),
      () => window.removeEventListener('wheel', onWheel),
      weather.onChange(() => this.show(true)),
      daytime.onChange(() => this.show(true)),
      session.subscribe(() => this.show(false)),
    );
    this.show(false);
  }

  dispose(): void {
    for (const stop of this.stops.splice(0)) stop();
    clearTimeout(this.glow);
    this.bar.remove();
  }

  private show(changed: boolean): void {
    this.range.value = String(this.weather.target);
    this.range.setAttribute('aria-valuetext', this.weather.target === 0 ? '맑음' : `비 ${Math.round(this.weather.target * 100)}%`);
    this.hours.value = String(this.daytime.target);
    this.clock.value = hourText(this.daytime.target);
    this.hours.setAttribute('aria-valuetext', this.clock.value);
    this.bar.classList.toggle('is-playing', this.session.playing);
    if (!changed) return;
    this.bar.classList.add('is-changed');
    clearTimeout(this.glow);
    this.glow = setTimeout(() => this.bar.classList.remove('is-changed'), 1500);
  }

  private button(label: string, paths: string, press: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.innerHTML = icon(paths);
    button.addEventListener('click', press);
    return button;
  }
}
