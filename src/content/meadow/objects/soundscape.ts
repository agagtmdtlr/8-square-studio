import { dot, normalize, sub, type Vec3 } from '../../../lib/math/math';
import { GIANTS } from './giants';
import type { LightningStrike } from './lightning';
import type { SkyTv } from './skyTvs';
import type { WindFrame } from './wind';

/**
 * 초원에서 지금 들려야 할 것 (docs/content/meadow.md "소리"). 월드 상태에서 소리의 크기·방향·때만 정하고, 소리를 내는 일은 `sound/meadowSound.ts`가 맡는다.
 * Web Audio와 DOM에 의존하지 않는다.
 */
export const SOUNDSCAPE = {
  /** 천둥이 번개보다 늦는 시간: 거리 / 이 빠르기 (초). 실제(340)보다 늦춰 멀고 크게 느끼게 한다 */
  thunderSpeed: 95,
  /** 거인 발소리가 늦는 시간과 다 잦아드는 거리 */
  stepSpeed: 300,
  stepReach: 640,
  /** 플레이어의 보폭 (단위) */
  stride: 3.6,
  /** 한꺼번에 들리는 텔레비전 수 */
  voices: 3,
};

export type SoundEvent =
  | { readonly kind: 'thunder'; readonly delay: number; readonly gain: number; readonly pan: number; readonly close: number }
  | { readonly kind: 'giantStep'; readonly delay: number; readonly gain: number; readonly pan: number; readonly depth: number }
  | { readonly kind: 'footstep'; readonly gain: number; readonly side: number };

export interface TvVoice {
  readonly key: string;
  readonly gain: number;
  readonly pan: number;
  readonly phase: number;
}

export interface SoundFrame {
  readonly time: number;
  readonly hush: number;
  readonly wind: number;
  /** 듣는 자리를 지나는 돌풍 띠 (0~1) */
  readonly gust: number;
  readonly voices: readonly TvVoice[];
  readonly events: readonly SoundEvent[];
}

export interface SoundInput {
  readonly time: number;
  readonly hush: number;
  readonly wind: WindFrame;
  readonly ear: Vec3;
  /** 카메라 오른쪽 (단위 벡터) */
  readonly right: Vec3;
  /** 땅을 딛고 있는 몸의 수평 빠르기 */
  readonly speed: number;
  readonly strike: LightningStrike | undefined;
  readonly tvs: readonly SkyTv[];
  readonly giants: readonly { readonly x: number; readonly z: number; readonly height: number; readonly phase: number }[];
}

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

/** 듣는 쪽에서 본 좌우 (-1 왼쪽 ~ 1 오른쪽). 바로 옆이어도 반대쪽 귀에 조금 남긴다 */
export function panOf(ear: Vec3, right: Vec3, at: Vec3): number {
  const d = sub(at, ear);
  return Math.hypot(...d) < 1e-3 ? 0 : 0.85 * dot(normalize(d), right);
}

/** 듣는 자리의 돌풍 (잔디 셰이더의 `landGust`와 같은 물결의 큰 겹) */
export function gustAt(wind: WindFrame, x: number, z: number): number {
  const [dx, dz] = wind.direction;
  const along = x * dx + z * dz - wind.gustTravel;
  const across = -x * dz + z * dx;
  const wave = Math.sin(along * 0.11 + Math.sin(across * 0.045 + wind.gustTravel * 0.02) * 1.6);
  const t = clamp01((wave + 0.1) / 1.1);
  return t * t * (3 - 2 * t) * wind.strength;
}

/** 프레임마다 월드를 듣고, 막 일어난 일(번개, 거인의 발, 내 발)을 한 번씩만 알린다 */
export class Soundscape {
  private strike: LightningStrike | undefined;
  private readonly giantSteps: number[] = [];
  private lastTime: number | undefined;
  private walked = 0;
  private side = 1;

  frame(input: SoundInput): SoundFrame {
    const { time, hush, ear, right } = input;
    const dt = this.lastTime === undefined ? 0 : Math.max(0, Math.min(0.1, time - this.lastTime));
    this.lastTime = time;
    const events: SoundEvent[] = [];

    if (input.strike && input.strike !== this.strike) {
      const { cloud, bolt } = input.strike;
      const distance = Math.hypot(...sub(cloud, ear));
      const close = clamp01(1 - (distance - 110) / 170) * (bolt.length > 0 ? 1 : 0.35);
      events.push({ kind: 'thunder', delay: distance / SOUNDSCAPE.thunderSpeed, gain: 0.45 + 0.55 * close, pan: panOf(ear, right, cloud) * 0.6, close });
    }
    this.strike = input.strike;

    input.giants.forEach(({ x, z, height, phase }, i) => {
      const step = Math.floor(phase / Math.PI + 0.5);
      const before = this.giantSteps[i];
      this.giantSteps[i] = step;
      if (before === undefined || step === before) return;
      const distance = Math.hypot(x - ear[0], z - ear[2]);
      const gain = clamp01(1 - distance / SOUNDSCAPE.stepReach) * (height / GIANTS.height[1]) * 1.3;
      if (gain > 0.02) events.push({ kind: 'giantStep', delay: distance / SOUNDSCAPE.stepSpeed, gain, pan: panOf(ear, right, [x, ear[1], z]) * 0.7, depth: height / GIANTS.height[1] });
    });

    this.walked += input.speed * dt;
    if (this.walked > SOUNDSCAPE.stride) {
      this.walked = 0;
      this.side = -this.side;
      events.push({ kind: 'footstep', gain: clamp01(input.speed / 6), side: this.side });
    }

    const voices = input.tvs
      .filter((tv) => !tv.dead || hush > 0.3)
      .map((tv) => ({ tv, gain: tv.size / (Math.hypot(...sub(tv.position, ear)) + 6) }))
      .sort((a, b) => b.gain - a.gain)
      .slice(0, SOUNDSCAPE.voices)
      .map(({ tv, gain }) => ({ key: tv.key, gain: clamp01(gain * 2.2), pan: panOf(ear, right, tv.position), phase: tv.phase }));

    return { time, hush, wind: input.wind.strength, gust: gustAt(input.wind, ear[0], ear[2]), voices, events };
  }
}
