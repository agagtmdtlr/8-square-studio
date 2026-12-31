import type { Vec3 } from '../math/math';

/**
 * 움직이지 않는 장면을 작은 칸(복셀)으로 나눈 것 (docs/lib/gi.md). 칸마다 면의 평균 색(선형 rgb 8비트씩)과 찬 칸 표시를 담는다.
 * 광선이 이 칸들을 지나며 빛이 닿는 면을 찾는다. GPU와 DOM에 의존하지 않는다.
 */
export class VoxelScene {
  readonly size: Vec3;
  /** 칸마다 0(빈 칸), 0xFFbbggrr(막힌 면) 또는 0x80bbggrr(빛이 비치는 천) */
  readonly data: Uint32Array;

  constructor(
    readonly min: Vec3,
    max: Vec3,
    /** 칸 한 변 (월드) */
    readonly cell: number,
  ) {
    this.size = [0, 1, 2].map((c) => Math.max(1, Math.ceil((max[c] - min[c]) / cell))) as [number, number, number];
    this.data = new Uint32Array(this.size[0] * this.size[1] * this.size[2]);
  }

  /** 월드 삼각형이 지나는 칸을 채운다: 칸 반보다 촘촘하게 점을 찍는다 */
  addTriangle(a: Vec3, b: Vec3, c: Vec3, color: number): void {
    const longest = Math.max(distance(a, b), distance(b, c), distance(c, a));
    const n = Math.max(1, Math.ceil((longest / this.cell) * 2));
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n - i; j++) {
        const u = i / n;
        const v = j / n;
        this.fill(a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * v, a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v, a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * v, color);
      }
    }
  }

  /** 이 자리의 칸이 찼나 (밖은 빈 것으로 본다) */
  filled(x: number, y: number, z: number): boolean {
    const at = this.index(x, y, z);
    return at >= 0 && this.data[at] !== 0;
  }

  private fill(x: number, y: number, z: number, color: number): void {
    const at = this.index(x, y, z);
    // 천이 벽에 닿은 칸은 벽이 이긴다
    if (at >= 0 && this.data[at] >>> 24 !== 255) this.data[at] = color;
  }

  private index(x: number, y: number, z: number): number {
    const i = Math.floor((x - this.min[0]) / this.cell);
    const j = Math.floor((y - this.min[1]) / this.cell);
    const k = Math.floor((z - this.min[2]) / this.cell);
    if (i < 0 || j < 0 || k < 0 || i >= this.size[0] || j >= this.size[1] || k >= this.size[2]) return -1;
    return i + this.size[0] * (j + this.size[1] * k);
  }
}

const distance = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** 선형 rgb(0~1)를 `VoxelScene`의 칸 색으로. `cloth`면 빛의 일부가 지나간다 */
export function voxelColor(rgb: readonly number[], cloth = false): number {
  const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return (((cloth ? 128 : 255) << 24) | (byte(rgb[2]) << 16) | (byte(rgb[1]) << 8) | byte(rgb[0])) >>> 0;
}
