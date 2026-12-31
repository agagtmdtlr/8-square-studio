/** 격자 한 칸을 한 방향으로 나누는 수. 그리는 격자 간격은 시뮬레이션 간격의 이 분의 일이다 */
export const SURFACE_SPLIT = 3;

/**
 * 천의 그리는 면 (docs/content/holo.md "그리는 면"): 시뮬레이션 점을 조종점으로 삼은 균일 3차 B-스플라인 면을 촘촘한 격자로 읽는다.
 * 면의 기울기와 굽이가 칸 사이에서도 끊기지 않아 삼각형이 보이지 않고, 한 칸짜리 날카로운 접힘은 둥글게 이어진다. GPU와 DOM에 의존하지 않는다.
 * 점은 언제나 둘레 조종점의 가중 평균이라 바닥 아래로 내려가지 않는다. 가장자리는 끝 점을 되풀이해 쓴다.
 * 가로를 먼저 섞어 두고(줄마다) 세로를 섞는다. 법선은 두 방향 기울기의 외적(+Z × +X, 펴진 천에서 위)이다.
 */
export class ClothSurface {
  /** 그리는 격자 한 변의 점 수 */
  readonly side: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  /** 가로를 섞은 줄: 조종점 줄마다 (자리 3, 가로 기울기 3) */
  private readonly rows: Float32Array;
  /** 나눈 자리마다 네 조종점의 몫과 기울기 몫 */
  private readonly weight: Float32Array;
  private readonly slope: Float32Array;

  constructor(
    private readonly points: Float32Array,
    private readonly count: number,
    private readonly split = SURFACE_SPLIT,
  ) {
    const side = (this.side = (count - 1) * split + 1);
    this.positions = new Float32Array(side * side * 3);
    this.normals = new Float32Array(side * side * 3);
    this.uvs = new Float32Array(side * side * 2);
    for (let j = 0, k = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        this.uvs[k++] = i / (side - 1);
        this.uvs[k++] = j / (side - 1);
      }
    }
    this.rows = new Float32Array(count * side * 6);
    this.weight = new Float32Array(split * 4);
    this.slope = new Float32Array(split * 4);
    for (let s = 0; s < split; s++) {
      const t = s / split;
      const u = 1 - t;
      this.weight.set([(u * u * u) / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, (t * t * t) / 6], s * 4);
      this.slope.set([(-u * u) / 2, (3 * t * t - 4 * t) / 2, (-3 * t * t + 2 * t + 1) / 2, (t * t) / 2], s * 4);
    }
    this.update();
  }

  /** 삼각형 번호 (칸마다 대각을 엇갈린다) */
  index(): Uint32Array {
    const n = this.side;
    const out = new Uint32Array((n - 1) * (n - 1) * 6);
    let k = 0;
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i;
        const quad = (i + j) % 2 === 0 ? [a, a + n, a + 1, a + 1, a + n, a + n + 1] : [a, a + n, a + n + 1, a, a + n + 1, a + 1];
        for (const v of quad) out[k++] = v;
      }
    }
    return out;
  }

  /** 지금 조종점으로 자리와 법선을 다시 잰다 */
  update(): void {
    const { points, count, split, side, rows, weight, slope, positions, normals } = this;
    const last = count - 1;
    for (let j = 0; j < count; j++) {
      const row = j * count;
      let o = j * side * 6;
      for (let i = 0; i < side; i++) {
        const base = (i / split) | 0;
        const w = (i - base * split) * 4;
        const a = (row + Math.max(base - 1, 0)) * 3;
        const b = (row + base) * 3;
        const c = (row + Math.min(base + 1, last)) * 3;
        const d = (row + Math.min(base + 2, last)) * 3;
        const w0 = weight[w], w1 = weight[w + 1], w2 = weight[w + 2], w3 = weight[w + 3];
        const s0 = slope[w], s1 = slope[w + 1], s2 = slope[w + 2], s3 = slope[w + 3];
        for (let k = 0; k < 3; k++) {
          const pa = points[a + k], pb = points[b + k], pc = points[c + k], pd = points[d + k];
          rows[o + k] = pa * w0 + pb * w1 + pc * w2 + pd * w3;
          rows[o + k + 3] = pa * s0 + pb * s1 + pc * s2 + pd * s3;
        }
        o += 6;
      }
    }
    const stride = side * 6;
    let o = 0;
    for (let j = 0; j < side; j++) {
      const base = (j / split) | 0;
      const w = (j - base * split) * 4;
      const w0 = weight[w], w1 = weight[w + 1], w2 = weight[w + 2], w3 = weight[w + 3];
      const s0 = slope[w], s1 = slope[w + 1], s2 = slope[w + 2], s3 = slope[w + 3];
      let a = Math.max(base - 1, 0) * stride;
      let b = base * stride;
      let c = Math.min(base + 1, last) * stride;
      let d = Math.min(base + 2, last) * stride;
      for (let i = 0; i < side; i++) {
        const ax = rows[a], ay = rows[a + 1], az = rows[a + 2];
        const bx = rows[b], by = rows[b + 1], bz = rows[b + 2];
        const cx = rows[c], cy = rows[c + 1], cz = rows[c + 2];
        const dx = rows[d], dy = rows[d + 1], dz = rows[d + 2];
        positions[o] = ax * w0 + bx * w1 + cx * w2 + dx * w3;
        positions[o + 1] = ay * w0 + by * w1 + cy * w2 + dy * w3;
        positions[o + 2] = az * w0 + bz * w1 + cz * w2 + dz * w3;
        const sx = rows[a + 3] * w0 + rows[b + 3] * w1 + rows[c + 3] * w2 + rows[d + 3] * w3;
        const sy = rows[a + 4] * w0 + rows[b + 4] * w1 + rows[c + 4] * w2 + rows[d + 4] * w3;
        const sz = rows[a + 5] * w0 + rows[b + 5] * w1 + rows[c + 5] * w2 + rows[d + 5] * w3;
        const tx = ax * s0 + bx * s1 + cx * s2 + dx * s3;
        const ty = ay * s0 + by * s1 + cy * s2 + dy * s3;
        const tz = az * s0 + bz * s1 + cz * s2 + dz * s3;
        const nx = ty * sz - tz * sy;
        const ny = tz * sx - tx * sz;
        const nz = tx * sy - ty * sx;
        const inv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
        normals[o] = nx * inv;
        normals[o + 1] = ny * inv;
        normals[o + 2] = nz * inv;
        o += 3;
        a += 6;
        b += 6;
        c += 6;
        d += 6;
      }
    }
  }
}
