import { createRandom } from '../math/random';

/** 소리 재료: 고정 시드로 지은 파형 (받아 온 소리 파일은 없다). 모두 끊김 없이 되풀이된다. DOM에 의존하지 않는다 */

/** 끝과 처음을 `overlap`개만큼 겹쳐 이음매를 없앤다. `raw`는 `length + overlap`개다 */
export function seamless(raw: Float32Array, length: number): Float32Array {
  const overlap = raw.length - length;
  const out = raw.slice(0, length);
  for (let i = 0; i < overlap; i++) {
    const t = i / overlap;
    out[i] = raw[i] * Math.sqrt(t) + raw[length + i] * Math.sqrt(1 - t);
  }
  return out;
}

/** 분홍 잡음 (Paul Kellet의 알려진 필터 근사). 크기 약 ±1 */
export function pinkNoise(length: number, seed: number): Float32Array {
  const random = createRandom(seed);
  const overlap = Math.floor(length * 0.1);
  const raw = new Float32Array(length + overlap);
  let [b0, b1, b2] = [0, 0, 0];
  for (let i = 0; i < raw.length; i++) {
    const w = random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    raw[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
  }
  return seamless(raw, length);
}

/** 갈색 잡음 (낮은 우르릉). 크기 약 ±1 */
export function brownNoise(length: number, seed: number): Float32Array {
  const random = createRandom(seed);
  const overlap = Math.floor(length * 0.1);
  const raw = new Float32Array(length + overlap);
  let v = 0;
  for (let i = 0; i < raw.length; i++) {
    v = (v + (random() * 2 - 1) * 0.02) / 1.004;
    raw[i] = v * 5;
  }
  return seamless(raw, length);
}

/** 빗방울 하나하나의 소리: 가장 낮은 음과 음의 폭(Hz), 잦아드는 시간(초)의 범위, 음이 올라가는 빠르기, 방울마다의 크기 */
export interface DropTone {
  readonly low: number;
  readonly spread: number;
  readonly decay: readonly [number, number];
  readonly chirp: number;
  /** 가장 작은 크기와 더해지는 폭. `even`이면 고르게, 아니면 어쩌다 하나만 크다 (기본 0.08 + 0.5) */
  readonly loud?: { readonly low: number; readonly spread: number; readonly even: boolean };
}

/** 풀잎에 듣는 방울: 낮고 짧은 톡 (고음의 치직거림 없이) */
export const LEAF_DROPS: DropTone = { low: 260, spread: 900, decay: [0.006, 0.02], chirp: 6 };

/** 빗방울 소리를 `perSecond`개씩 흩뿌린 되풀이 파형 */
export function rainPatter(rate: number, seconds: number, perSecond: number, seed: number, tone: DropTone = LEAF_DROPS): Float32Array {
  const random = createRandom(seed);
  const length = Math.floor(rate * seconds);
  const out = new Float32Array(length);
  const drops = Math.floor(perSecond * seconds);
  for (let d = 0; d < drops; d++) {
    const at = Math.floor(random() * length);
    const pitch = tone.low + tone.spread * random() ** 2;
    const { low, spread, even } = tone.loud ?? { low: 0.08, spread: 0.5, even: false };
    const loud = low + spread * random() ** (even ? 1 : 4);
    const decay = tone.decay[0] + (tone.decay[1] - tone.decay[0]) * random();
    const n = Math.floor(rate * decay * 6);
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      out[(at + i) % length] += loud * Math.min(1, t / 0.0012) * Math.exp(-t / decay) * Math.sin(2 * Math.PI * pitch * t * (1 + t * tone.chirp));
    }
  }
  return out;
}

/** 돌로 둘러싸인 넓은 곳의 울림 (`ConvolverNode`에 넣는 한 귀 몫): 늦게 올수록 높은 소리가 먼저 사라진다 */
export function hallImpulse(rate: number, seconds: number, seed: number): Float32Array {
  const random = createRandom(seed);
  const out = new Float32Array(Math.floor(rate * seconds));
  let smooth = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / out.length;
    smooth += (random() * 2 - 1 - smooth) * (0.75 - 0.6 * t);
    out[i] = smooth * Math.exp(-6.9 * t) * Math.min(1, i / (rate * 0.004));
  }
  return out;
}
