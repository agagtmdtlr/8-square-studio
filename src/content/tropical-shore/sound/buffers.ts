import { createRandom } from '../../../lib/math/random';

/** 소리 재료: 고정 시드로 지은 되풀이 파형 (초원 `sound/buffers.ts`와 같은 식. 콘텐츠끼리는 가져오지 않으므로 따로 둔다) */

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
