import { createRandom } from '../../../lib/math/random';

/** 소리 재료: 고정 시드로 지은 파형 (받아 온 소리 파일은 없다). 모두 끊김 없이 되풀이된다 */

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

/** 풀잎에 듣는 빗방울: 낮고 짧은 톡 소리를 흩뿌린다 (고음의 치직거림 없이) */
export function rainPatter(rate: number, seconds: number, perSecond: number, seed: number): Float32Array {
  const random = createRandom(seed);
  const length = Math.floor(rate * seconds);
  const out = new Float32Array(length);
  const drops = Math.floor(perSecond * seconds);
  for (let d = 0; d < drops; d++) {
    const at = Math.floor(random() * length);
    const pitch = 260 + 900 * random() ** 2;
    const loud = 0.08 + 0.5 * random() ** 4;
    const decay = 0.006 + 0.014 * random();
    const n = Math.floor(rate * decay * 6);
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      out[(at + i) % length] += loud * Math.min(1, t / 0.0012) * Math.exp(-t / decay) * Math.sin(2 * Math.PI * pitch * t * (1 + t * 6));
    }
  }
  return out;
}

/**
 * 말소리처럼 들리지만 말이 아닌 웅얼거림: 성대 톱니파를 음절마다 다른 두 공명에 통과시킨다.
 * 한 바퀴 끝에서 소리가 비므로 이음매가 없다.
 */
export function murmur(rate: number, seconds: number, seed: number): Float32Array {
  const random = createRandom(seed);
  const length = Math.floor(rate * seconds);
  const out = new Float32Array(length);
  let at = Math.floor(rate * 0.3);
  let glottis = 0;
  while (at < length - rate * 0.5) {
    const phrase = 3 + Math.floor(random() * 7);
    const base = 96 + 30 * random();
    for (let s = 0; s < phrase && at < length - rate * 0.4; s++) {
      const n = Math.floor(rate * (0.1 + 0.13 * random()));
      const [f1, f2] = [300 + 420 * random(), 850 + 1100 * random()];
      const loud = 0.5 + 0.5 * random();
      const pitch = base * (1.12 - 0.24 * (s / phrase)) * (0.96 + 0.08 * random());
      const state = [0, 0, 0, 0];
      const [k1, k2] = [f1, f2].map((f) => 2 * Math.sin((Math.PI * f) / rate));
      for (let i = 0; i < n; i++) {
        glottis = (glottis + pitch / rate) % 1;
        const x = (glottis * 2 - 1) * Math.sin((Math.PI * i) / n) * loud;
        // 상태 변수 대역 통과 둘
        state[1] += k1 * (x - state[0] - 0.22 * state[1]);
        state[0] += k1 * state[1];
        state[3] += k2 * (x - state[2] - 0.16 * state[3]);
        state[2] += k2 * state[3];
        out[at + i] += state[1] * 0.12 + state[3] * 0.05;
      }
      at += Math.floor(n * (0.85 + 0.3 * random()));
    }
    at += Math.floor(rate * (0.25 + 0.9 * random()));
  }
  return out;
}
