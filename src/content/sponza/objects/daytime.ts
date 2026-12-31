import type { Vec3 } from '../../../lib/math/math';
import { TUNED } from '../tuning';

/** 고를 수 있는 시각: 해가 지평선 위에 있는 동안 */
export const FIRST_HOUR = 6.25;
export const LAST_HOUR = 17.75;
/** 키를 한 번 누를 때 흐르는 시간 */
export const HOUR_STEP = 0.25;
/** 고른 시각을 따라가는 빠르기 (1/초) */
const FOLLOW = 6;

/**
 * 시각의 해 방향. 해는 6시에 +X(회랑 끝 쪽)에서 떠 12시에 가장 높고 18시에 −X로 진다. 마당의 긴 쪽을 따라 지나가서 낮은 해가 회랑 깊이 든다.
 * `tilt`는 한낮의 해가 천정에서 +Z로 기운 각도(도)다.
 */
export function sunAt(hour: number, tilt = TUNED.environment.sunTilt): Vec3 {
  const angle = ((hour - 6) / 12) * Math.PI;
  const lean = (tilt * Math.PI) / 180;
  return [Math.cos(angle), Math.sin(angle) * Math.cos(lean), Math.sin(angle) * Math.sin(lean)];
}

/** 시각을 사람이 읽는 글로: 오전 9:15 */
export function hourText(hour: number): string {
  const minutes = Math.round(hour * 60);
  const h = Math.floor(minutes / 60);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${String(minutes % 60).padStart(2, '0')}`;
}

/** 보는 사람이 고르는 하루의 시각 (docs/content/sponza.md "하루의 해"). GPU와 DOM에 의존하지 않는다 */
export class Daytime {
  /** 지금 시각 (고른 시각을 부드럽게 따라간다) */
  hour: number;
  private chosen: number;
  private readonly listeners = new Set<() => void>();

  constructor(hour = TUNED.environment.startHour) {
    this.hour = this.chosen = clampHour(hour);
  }

  get target(): number {
    return this.chosen;
  }

  set target(value: number) {
    const next = Number.isFinite(value) ? clampHour(value) : this.chosen;
    if (next === this.chosen) return;
    this.chosen = next;
    for (const listener of this.listeners) listener();
  }

  get sun(): Vec3 {
    return sunAt(this.hour);
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  advance(seconds: number): void {
    this.hour += (this.chosen - this.hour) * (1 - Math.exp(-Math.max(0, seconds) * FOLLOW));
    if (Math.abs(this.chosen - this.hour) < 0.002) this.hour = this.chosen;
  }
}

const clampHour = (hour: number) => Math.max(FIRST_HOUR, Math.min(LAST_HOUR, hour));

/** 주소의 `?hour=17.5`: 그 시각으로 연다 (없으면 튜닝의 처음 시각) */
export function startHour(search = typeof location === 'undefined' ? '' : location.search): number {
  const text = new URLSearchParams(search).get('hour');
  const value = Number(text);
  return text && Number.isFinite(value) ? clampHour(value) : TUNED.environment.startHour;
}
