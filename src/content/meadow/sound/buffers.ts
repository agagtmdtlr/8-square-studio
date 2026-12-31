import { createRandom } from '../../../lib/math/random';

/** 소리 재료: 고정 시드로 지은 파형. 잡음과 빗방울은 공용 `lib/sound`의 것이다 */
export { brownNoise, pinkNoise, rainPatter } from '../../../lib/sound';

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
