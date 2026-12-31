import type { Vec3 } from '../math/math';
import { FIELD_STRIDE, VectorField, type VectorFieldDesc } from './vectorField';

/** 표면까지의 부호 있는 거리 (안쪽 음수) */
export type DistanceFunction = (x: number, y: number, z: number) => number;

export interface SurfaceShape {
  readonly distance: DistanceFunction;
  /** 자리 `p`(바깥 방향 `n`)에서 흐르고 싶은 쪽. 표면을 따라가는 몫만 쓰므로 표면과 나란하지 않아도 된다. 길이가 빠르기가 된다 (1을 넘으면 1) */
  readonly guide: (p: Vec3, n: Vec3) => Vec3;
  /** 표면에서 거리 1만큼 떨어졌을 때 끌어당기는 세기 */
  readonly pull: number;
  /** 가장 센 끌어당김 (멀리서 모여드는 빠르기) */
  readonly reach: number;
}

const STILL: Vec3 = [0, 0, 0];

/** 거리를 성기게 재는 간격 (격자점 수) */
const BLOCK = 4;

/**
 * 거리장으로 준 모양의 표면을 따라 흐르는 벡터 필드를 굽는다 (docs/lib/vectorField.md "표면 필드"). 벡터는 표면으로 끌어당기는 몫과
 * 표면을 따라가는 몫의 합이고, 넷째 칸에 부호 있는 거리를 남겨 파티클이 표면의 자리와 방향을 읽는다.
 * 격자점이 많아(100만 개쯤) 한꺼번에 하면 화면이 멈추므로 `step`으로 나눠 굽는다. 표면에서 먼 칸은 성긴 거리를 섞어 채운다.
 */
export class SurfaceBake {
  readonly field: VectorField;
  private readonly jobs: Generator<void>;
  private finished = false;
  /** 이보다 멀면 거리를 재지 않고 섞는다 (월드) */
  private near = 0;

  constructor(
    desc: VectorFieldDesc,
    private readonly shape: SurfaceShape,
  ) {
    if (desc.size.some((n) => (n - 1) % BLOCK !== 0)) throw new Error(`표면 필드의 격자점 수는 ${BLOCK}의 배수 + 1입니다: ${desc.size.join(' × ')}`);
    this.field = new VectorField(desc);
    this.field.surface = true;
    this.jobs = this.run();
  }

  get done(): boolean {
    return this.finished;
  }

  /** `milliseconds`쯤 굽고 돌아온다. 다 구웠으면 참 */
  step(milliseconds: number): boolean {
    const until = performance.now() + milliseconds;
    while (!this.finished && performance.now() < until) this.finished = this.jobs.next().done === true;
    return this.finished;
  }

  finish(): VectorField {
    while (!this.step(1000));
    return this.field;
  }

  private *run(): Generator<void> {
    const { field, shape } = this;
    const { data } = field;
    const [nx, ny, nz] = field.size;
    const cell = [0, 1, 2].map((k) => (field.max[k] - field.min[k]) / (field.size[k] - 1));
    const strides = [FIELD_STRIDE, nx * FIELD_STRIDE, nx * ny * FIELD_STRIDE];
    const measure = (x: number, y: number, z: number) => {
      data[field.offset(x, y, z) + 3] = shape.distance(field.min[0] + x * cell[0], field.min[1] + y * cell[1], field.min[2] + z * cell[2]);
    };
    for (let z = 0; z < nz; z += BLOCK) for (let y = 0; y < ny; y += BLOCK, yield) for (let x = 0; x < nx; x += BLOCK) measure(x, y, z);
    // 칸 하나를 다 덮는 거리. 식으로 빚은 거리가 정확하지 않으니 여유를 둔다
    const near = (this.near = 1.5 * BLOCK * Math.hypot(cell[0], cell[1], cell[2]));
    for (let bz = 0; bz < nz - 1; bz += BLOCK)
      for (let by = 0; by < ny - 1; by += BLOCK)
        for (let bx = 0; bx < nx - 1; bx += BLOCK, yield) this.fillBlock(bx, by, bz, near, measure);
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++, yield)
        for (let x = 0; x < nx; x++) {
          const o = field.offset(x, y, z);
          const at = [x, y, z];
          const n: [number, number, number] = [0, 0, 0];
          for (let k = 0; k < 3; k++) {
            const [up, down] = [at[k] < field.size[k] - 1 ? strides[k] : 0, at[k] > 0 ? strides[k] : 0];
            n[k] = (data[o + up + 3] - data[o - down + 3]) / (cell[k] * ((up + down) / strides[k]));
          }
          this.flow(o, field.position(x, y, z), n);
        }
    field.version++;
  }

  /** 성긴 여덟 모서리 안의 격자점: 표면이 가까우면 재고, 멀면 모서리를 섞는다 */
  private fillBlock(bx: number, by: number, bz: number, near: number, measure: (x: number, y: number, z: number) => void): void {
    const { field } = this;
    const { data } = field;
    const corners = Array.from({ length: 8 }, (_, i) => data[field.offset(bx + (i & 1) * BLOCK, by + ((i >> 1) & 1) * BLOCK, bz + (i >> 2) * BLOCK) + 3]);
    const close = corners.some((d) => Math.abs(d) < near);
    for (let z = 0; z <= BLOCK; z++)
      for (let y = 0; y <= BLOCK; y++)
        for (let x = 0; x <= BLOCK; x++) {
          if (x % BLOCK === 0 && y % BLOCK === 0 && z % BLOCK === 0) continue;
          // 이웃 칸과 겹치는 면은 앞 칸이 채운다. 상자의 끝 면만 여기서 채운다
          if ((x === BLOCK && bx + BLOCK < field.size[0] - 1) || (y === BLOCK && by + BLOCK < field.size[1] - 1) || (z === BLOCK && bz + BLOCK < field.size[2] - 1)) continue;
          if (close) {
            measure(bx + x, by + y, bz + z);
            continue;
          }
          const [tx, ty, tz] = [x / BLOCK, y / BLOCK, z / BLOCK];
          let d = 0;
          for (let i = 0; i < 8; i++) d += corners[i] * (i & 1 ? tx : 1 - tx) * ((i >> 1) & 1 ? ty : 1 - ty) * (i >> 2 ? tz : 1 - tz);
          data[field.offset(bx + x, by + y, bz + z) + 3] = d;
        }
  }

  /** 격자점 하나의 벡터: 표면을 따라가는 몫 + 표면으로 끌어당기는 몫 */
  private flow(o: number, p: Vec3, gradient: [number, number, number]): void {
    const { data } = this.field;
    const { guide, pull, reach } = this.shape;
    const distance = data[o + 3];
    const l = Math.sqrt(gradient[0] ** 2 + gradient[1] ** 2 + gradient[2] ** 2) || 1;
    const n: Vec3 = [gradient[0] / l, gradient[1] / l, gradient[2] / l];
    // 표면을 따라가는 몫은 표면 가까이에서만 쓴다. 멀리서는 모여들기만 하므로 셈하지 않는다
    const g = Math.abs(distance) < this.near ? guide(p, n) : STILL;
    const lift = g[0] * n[0] + g[1] * n[1] + g[2] * n[2];
    const along = [g[0] - n[0] * lift, g[1] - n[1] * lift, g[2] - n[2] * lift];
    const s = 1 / Math.max(1, Math.hypot(along[0], along[1], along[2]));
    const back = -Math.max(-reach, Math.min(reach, distance * pull));
    for (let k = 0; k < 3; k++) data[o + k] = along[k] * s + n[k] * back;
  }
}
