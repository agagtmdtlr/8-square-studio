/** 소리 켜고 끄기가 보는 놀이 상태 (실행 틀 `PlaySession`의 일부) */
export interface SoundSession {
  readonly playing: boolean;
  subscribe(listener: () => void): () => void;
}

/** 켜고 끌 수 있는 소리 한 벌 */
export interface SwitchedSound<Frame> {
  /** `seconds` 동안 전체 크기를 켜거나 끈다 */
  fade(on: boolean, seconds: number): void;
  update(frame: Frame): void;
  dispose(): void;
}

/** 멈추거나 끌 때 잦아드는 시간과 켜질 때 차오르는 시간(초) */
const FADE = { out: 0.35, in: 1.6 };

/**
 * 씬 소리의 켜고 끄기. 브라우저는 누르기 전에는 소리를 막으므로 시작 단추로 플레이가 시작될 때 처음 만든다.
 * 플레이 중에만 들리고(멈춤·탭 가림이면 잦아든 뒤 쉰다) M으로 켜고 끈다. 고른 것은 `key`로 브라우저에 남는다.
 */
export class SoundSwitch<Frame, Sound extends SwitchedSound<Frame>> {
  protected sound: Sound | null = null;
  private context: AudioContext | null = null;
  private on: boolean;
  private rest: ReturnType<typeof setTimeout> | undefined;
  private readonly stops: (() => void)[] = [];

  constructor(
    protected readonly session: SoundSession,
    private readonly key: string,
    private readonly create: (context: AudioContext) => Sound,
  ) {
    this.on = read(key);
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'KeyM' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || !session.playing) return;
      this.on = !this.on;
      write(this.key, this.on);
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

  update(frame: Frame): void {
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
        this.sound = this.create(this.context);
      }
      void this.context.resume();
      this.sound?.fade(true, FADE.in);
    } else if (this.context) {
      this.sound?.fade(false, FADE.out);
      this.rest = setTimeout(() => void this.context?.suspend(), FADE.out * 2500);
    }
  }
}

function read(key: string): boolean {
  try {
    return localStorage.getItem(key) !== 'off';
  } catch {
    return true;
  }
}

function write(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? 'on' : 'off');
  } catch {
    // 저장소가 막힌 브라우저에서는 이번에만 기억한다
  }
}
