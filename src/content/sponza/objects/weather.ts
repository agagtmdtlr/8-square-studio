import { TUNED } from '../tuning';

const tuned = TUNED.rain;

/** 비 단추를 처음 켤 때의 세기 */
export const DEFAULT_RAIN = 0.6;
/** 키를 한 번 누르거나 휠을 한 칸 굴릴 때 바뀌는 세기 */
export const RAIN_STEP = 0.1;
/** 프레임 사이 시간이 이보다 길면(탭을 숨겼다 돌아옴 등) 이만큼만 흐른 것으로 친다 (초) */
const MAX_FRAME_SECONDS = 0.1;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** 이번 프레임의 날씨 (그림과 소리가 읽는다) */
export interface WeatherFrame {
  /** 지금 내리는 비 0(맑음)~1(폭우) */
  readonly rain: number;
  /** 바닥이 젖은 정도 0~1. 비를 맞아 차오르고 그친 뒤 천천히 마른다 */
  readonly wet: number;
  /** 하늘이 흐린 정도 0~1. 조금만 내려도 하늘은 다 흐리다 */
  readonly overcast: number;
  /** 날씨 시계 (초). 시작 화면과 멈춤 중에도 흐른다 */
  readonly time: number;
}

/**
 * Sponza의 날씨 (docs/content/sponza.md "날씨"). 보는 사람이 고른 비의 세기(`target`)를 천천히 따라가고, 바닥은 비를 맞은 만큼 젖었다가 마른다.
 * GPU와 DOM에 의존하지 않는다.
 */
export class Weather implements WeatherFrame {
  rain = 0;
  wet = 0;
  time = 0;
  private chosen = 0;
  /** 껐다 켤 때 되돌아올 세기 */
  private last = DEFAULT_RAIN;
  private readonly listeners = new Set<() => void>();

  /** `rain`이 있으면 그 비가 이미 한참 내린 상태로 시작한다 */
  constructor(rain = 0) {
    this.target = rain;
    this.rain = this.chosen;
    this.wet = this.soaked;
  }

  /** 고른 비의 세기 0~1 */
  get target(): number {
    return this.chosen;
  }

  set target(value: number) {
    const next = Number.isFinite(value) ? Math.round(clamp01(value) * 100) / 100 : 0;
    if (next === this.chosen) return;
    this.chosen = next;
    if (next > 0) this.last = next;
    for (const listener of this.listeners) listener();
  }

  get overcast(): number {
    const t = clamp01(this.rain / 0.25);
    return t * t * (3 - 2 * t);
  }

  /** 맑음 ⇄ 비 (켤 때는 마지막 세기로) */
  toggle(): void {
    this.target = this.chosen > 0 ? 0 : this.last;
  }

  /** 고른 세기가 바뀔 때마다 부른다. 돌려준 함수로 끊는다 */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  advance(seconds: number): void {
    const dt = Math.max(0, Math.min(MAX_FRAME_SECONDS, seconds));
    this.time += dt;
    this.rain += (this.chosen - this.rain) * (1 - Math.exp(-dt / Math.max(0.05, tuned.changeSeconds / 3)));
    if (Math.abs(this.chosen - this.rain) < 0.002) this.rain = this.chosen;
    // 셀수록 빨리 젖는다. 그치거나 약해지면 천천히 마른다
    const goal = this.soaked;
    if (goal > this.wet) this.wet = Math.min(goal, this.wet + (dt / tuned.soakSeconds) * (0.4 + this.rain));
    else this.wet = Math.max(goal, this.wet - dt / tuned.drySeconds);
  }

  /** 이 비가 오래 내렸을 때 젖는 정도: 이슬비에도 표면은 젖고, 셀수록 물이 고인다 */
  private get soaked(): number {
    return this.rain <= 0 ? 0 : 0.55 + 0.45 * Math.min(1, this.rain / 0.7);
  }
}

/** 주소의 `?rain=0.6`: 그 세기의 비가 내리는 채로 연다 (없으면 맑음) */
export function startRain(search = typeof location === 'undefined' ? '' : location.search): number {
  const value = Number(new URLSearchParams(search).get('rain') ?? 0);
  return Number.isFinite(value) ? clamp01(value) : 0;
}
