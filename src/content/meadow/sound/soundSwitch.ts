import { storageKey } from '../../../lib/storage/namespace';
import type { PlaySession } from '../../../runtime/session';
import type { SoundFrame } from '../objects/soundscape';
import { MeadowSound } from './meadowSound';

const KEY = storageKey('gameblog.meadow.sound');
/** 멈추거나 끌 때 잦아드는 시간과 켜질 때 차오르는 시간(초) */
const FADE = { out: 0.35, in: 1.6 };

/**
 * 초원 소리의 켜고 끄기. 브라우저는 누르기 전에는 소리를 막으므로 시작 단추로 플레이가 시작될 때 처음 만든다.
 * 플레이 중에만 들리고(멈춤·탭 가림이면 잦아든 뒤 쉰다) M으로 켜고 끈다. 고른 것은 브라우저에 남는다.
 */
export class SoundSwitch {
  private context: AudioContext | null = null;
  private sound: MeadowSound | null = null;
  private on = read();
  private rest: ReturnType<typeof setTimeout> | undefined;
  private readonly stops: (() => void)[] = [];

  constructor(private readonly session: PlaySession) {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'KeyM' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || !session.playing) return;
      this.on = !this.on;
      write(this.on);
      this.apply();
    };
    window.addEventListener('keydown', onKey);
    this.stops.push(
      () => window.removeEventListener('keydown', onKey),
      session.subscribe(() => this.apply()),
    );
  }

  get muted(): boolean {
    return !this.on;
  }

  /** 마이크 눈금에 띄울 크기 (0~1) */
  level(): number {
    return this.on && this.session.playing ? (this.sound?.level() ?? 0) : 0;
  }

  update(frame: SoundFrame): void {
    if (this.on && this.context?.state === 'running') this.sound?.update(frame);
  }

  dispose(): void {
    for (const stop of this.stops.splice(0)) stop();
    clearTimeout(this.rest);
    this.sound?.dispose();
    void this.context?.close();
    this.context = null;
    this.sound = null;
  }

  private apply(): void {
    const audible = this.on && this.session.playing;
    clearTimeout(this.rest);
    if (audible) {
      if (!this.context) {
        if (typeof AudioContext === 'undefined') return;
        this.context = new AudioContext();
        this.sound = new MeadowSound(this.context);
      }
      void this.context.resume();
      this.sound?.fade(true, FADE.in);
    } else if (this.context) {
      this.sound?.fade(false, FADE.out);
      this.rest = setTimeout(() => void this.context?.suspend(), FADE.out * 2500);
    }
  }
}

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

function write(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // 저장소가 막힌 브라우저에서는 이번에만 기억한다
  }
}
