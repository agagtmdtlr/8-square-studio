/**
 * 개체(감싸는 구)를 담는 해시 격자 둘 (docs/content/spheres.md "폭발 충돌"). 움직이는 쪽은 크기 차이가 커서 칸을 크기별 층으로 나눈다:
 * 층이 하나 오를 때마다 칸과 반지름 한계가 1/4이 되어, 작은 개체가 몰린 곳에서도 살펴볼 짝이 적다.
 * 서로 다른 칸이 한 바구니에 들 수 있으므로 꺼낸 쪽이 거리를 다시 본다.
 */
export const GRID_LAYERS = 4;
/** 층이 하나 오를 때 칸과 반지름 한계가 줄어드는 배수 */
const LAYER_RATIO = 4;

/** 반지름이 드는 층. 층 `n`은 반지름 `maxRadius / 4^n` 이하를 담는다 */
export function gridLayer(radius: number, maxRadius: number): number {
  let limit = maxRadius / LAYER_RATIO;
  let layer = 0;
  while (layer < GRID_LAYERS - 1 && radius <= limit) {
    limit /= LAYER_RATIO;
    layer++;
  }
  return layer;
}

function hash(layer: number, x: number, y: number, z: number): number {
  const h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(layer, 1640531527);
  return h ^ (h >>> 15);
}

const tableSize = (capacity: number) => 2 ** Math.max(10, Math.ceil(Math.log2(Math.max(1, capacity))));

/**
 * 멈춘 개체의 격자. 바구니마다 연결 목록 하나라 수십만 개를 넣어 둔 채 하나를 넣고 빼는 값이 일정하다.
 */
export class RestGrid {
  private readonly heads: Int32Array;
  private readonly next: Int32Array;
  private readonly previous: Int32Array;
  /** 개체가 든 바구니. -1이면 격자에 없다 */
  private readonly bucket: Int32Array;
  private readonly mask: number;
  private readonly inverse: number;

  constructor(
    capacity: number,
    private readonly maxRadius: number,
  ) {
    const size = tableSize(capacity);
    this.mask = size - 1;
    this.heads = new Int32Array(size).fill(-1);
    this.next = new Int32Array(capacity).fill(-1);
    this.previous = new Int32Array(capacity).fill(-1);
    this.bucket = new Int32Array(capacity).fill(-1);
    this.inverse = 0.5 / maxRadius;
  }

  add(i: number, x: number, y: number, z: number): void {
    this.remove(i);
    const { inverse } = this;
    const bucket = hash(0, Math.floor(x * inverse), Math.floor(y * inverse), Math.floor(z * inverse)) & this.mask;
    const head = this.heads[bucket];
    this.bucket[i] = bucket;
    this.next[i] = head;
    this.previous[i] = -1;
    if (head >= 0) this.previous[head] = i;
    this.heads[bucket] = i;
  }

  remove(i: number): void {
    const bucket = this.bucket[i];
    if (bucket < 0) return;
    const next = this.next[i];
    const previous = this.previous[i];
    if (previous >= 0) this.next[previous] = next;
    else this.heads[bucket] = next;
    if (next >= 0) this.previous[next] = previous;
    this.bucket[i] = -1;
  }

  /** 겉이 `reach` 안에 들 수 있는 개체 번호를 `out`에 쓰고 그 수를 돌려준다. 같은 번호가 두 번 나올 수 있고, `out`이 차면 거기서 멈춘다 */
  query(x: number, y: number, z: number, reach: number, out: Int32Array): number {
    const { heads, next, mask, inverse } = this;
    const range = reach + this.maxRadius;
    const x1 = Math.floor((x + range) * inverse);
    const y1 = Math.floor((y + range) * inverse);
    const z0 = Math.floor((z - range) * inverse);
    const z1 = Math.floor((z + range) * inverse);
    let n = 0;
    for (let cx = Math.floor((x - range) * inverse); cx <= x1; cx++) {
      for (let cy = Math.floor((y - range) * inverse); cy <= y1; cy++) {
        for (let cz = z0; cz <= z1; cz++) {
          for (let i = heads[hash(0, cx, cy, cz) & mask]; i >= 0; i = next[i]) {
            if (n === out.length) return n;
            out[n++] = i;
          }
        }
      }
    }
    return n;
  }
}

/**
 * 움직이는 개체의 격자. 걸음마다 통째로 다시 만든다. 칸 순서로 자리를 옮겨 적어 이웃을 훑을 때 메모리를 차례로 읽는다.
 */
export class MovingGrid {
  /** 칸 순서로 놓은 (x, y, z, 반지름)과 개체 번호, 층 */
  readonly sorted: Float32Array;
  readonly ids: Uint32Array;
  readonly layers: Uint8Array;
  count = 0;
  private readonly starts: Uint32Array;
  private readonly buckets: Uint32Array;
  private readonly layerOf: Uint8Array;
  private readonly population = new Array<number>(GRID_LAYERS).fill(0);
  private mask = 0;

  constructor(
    capacity: number,
    private readonly maxRadius: number,
  ) {
    this.sorted = new Float32Array(capacity * 4);
    this.ids = new Uint32Array(capacity);
    this.layers = new Uint8Array(capacity);
    this.starts = new Uint32Array(tableSize(capacity * 2) + 1);
    this.buckets = new Uint32Array(capacity);
    this.layerOf = new Uint8Array(capacity);
  }

  /** `list`의 앞 `length`개로 다시 만든다. 반지름이 0인 것은 뺀다 */
  build(body: Float32Array, list: Uint32Array, length: number): void {
    const { starts, buckets, layerOf, population, maxRadius, sorted, ids, layers } = this;
    // 표를 움직이는 수에 맞춰 줄여 쓴다 (비우는 값과 캐시)
    const size = Math.min(starts.length - 1, tableSize(length * 2));
    const mask = (this.mask = size - 1);
    starts.fill(0, 0, size + 1);
    population.fill(0);
    let count = 0;
    for (let n = 0; n < length; n++) {
      const at = list[n] * 4;
      const radius = body[at + 3];
      if (radius <= 0) continue;
      const layer = gridLayer(radius, maxRadius);
      const inverse = LAYER_RATIO ** layer / (2 * maxRadius);
      const bucket = hash(layer, Math.floor(body[at] * inverse), Math.floor(body[at + 1] * inverse), Math.floor(body[at + 2] * inverse)) & mask;
      buckets[n] = bucket;
      layerOf[n] = layer;
      population[layer]++;
      starts[bucket]++;
      count++;
    }
    for (let b = 0, sum = 0; b <= size; b++) {
      sum += starts[b];
      starts[b] = sum;
    }
    for (let n = length - 1; n >= 0; n--) {
      const from = list[n] * 4;
      if (body[from + 3] <= 0) continue;
      const slot = --starts[buckets[n]];
      ids[slot] = list[n];
      layers[slot] = layerOf[n];
      const to = slot * 4;
      sorted[to] = body[from];
      sorted[to + 1] = body[from + 1];
      sorted[to + 2] = body[from + 2];
      sorted[to + 3] = body[from + 3];
    }
    this.count = count;
  }

  /**
   * 칸 순서 `slot`의 개체와 겉이 `margin`(반지름 합의 몫) 안으로 가까운 짝의 칸 순서를 `out`에 쓰고 그 수를 돌려준다.
   * 짝마다 한 번만 나온다: 작은 쪽(더 높은 층)에서 찾고, 같은 층이면 순서가 앞선 쪽에서 찾는다.
   */
  pairsOf(slot: number, margin: number, out: Int32Array): number {
    const { sorted, layers, starts, mask, maxRadius, population } = this;
    const x = sorted[slot * 4];
    const y = sorted[slot * 4 + 1];
    const z = sorted[slot * 4 + 2];
    const r = sorted[slot * 4 + 3];
    const own = layers[slot];
    let n = 0;
    for (let layer = own; layer >= 0; layer--) {
      if (population[layer] === 0) continue;
      const largest = maxRadius / LAYER_RATIO ** layer;
      const inverse = 0.5 / largest;
      const range = (r + largest) * (1 + margin);
      const x1 = Math.floor((x + range) * inverse);
      const y1 = Math.floor((y + range) * inverse);
      const z0 = Math.floor((z - range) * inverse);
      const z1 = Math.floor((z + range) * inverse);
      for (let cx = Math.floor((x - range) * inverse); cx <= x1; cx++) {
        for (let cy = Math.floor((y - range) * inverse); cy <= y1; cy++) {
          for (let cz = z0; cz <= z1; cz++) {
            const bucket = hash(layer, cx, cy, cz) & mask;
            const end = starts[bucket + 1];
            for (let other = starts[bucket]; other < end; other++) {
              if (layers[other] !== layer || (layer === own && other <= slot)) continue;
              const at = other * 4;
              const dx = sorted[at] - x;
              const dy = sorted[at + 1] - y;
              const dz = sorted[at + 2] - z;
              const touch = (r + sorted[at + 3]) * (1 + margin);
              if (dx * dx + dy * dy + dz * dz >= touch * touch) continue;
              if (n === out.length) return n;
              out[n++] = other;
            }
          }
        }
      }
    }
    return n;
  }
}
