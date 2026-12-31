import type { Vec3 } from '../../../lib/math/math';

/** 지붕 높이 격자의 칸 크기 (미터) */
const CELL = 0.25;
/** 귀 둘레에서 하늘이 트였는지 보는 고리: 반지름(미터)과 무게 */
const RINGS: readonly (readonly [radius: number, weight: number])[] = [
  [0, 3],
  [1, 2],
  [2.5, 1.5],
  [5, 1],
];
const AROUND = 8;

/**
 * 위에서 내려다본 가장 높은 면의 높이 격자. 어느 자리 위로 하늘이 트였는지 CPU에서 묻는다 (소리: 지붕 아래면 먹먹하게).
 * 그림은 이것을 쓰지 않는다. 빗줄기·젖은 바닥은 하늘 가림의 곧장 위 깊이 그림으로 더 곱게 가린다. GPU와 DOM에 의존하지 않는다.
 */
export class Shelter {
  private readonly columns: number;
  private readonly rows: number;
  private readonly top: Float32Array;

  constructor(
    private readonly min: readonly [x: number, z: number],
    max: readonly [x: number, z: number],
  ) {
    this.columns = Math.max(1, Math.ceil((max[0] - min[0]) / CELL));
    this.rows = Math.max(1, Math.ceil((max[1] - min[1]) / CELL));
    this.top = new Float32Array(this.columns * this.rows).fill(-Infinity);
  }

  /** 월드 삼각형 하나를 격자에 올린다: 덮는 칸 가운데마다 그 자리 높이, 칸보다 작은 삼각형은 꼭짓점이 든 칸 */
  addTriangle(a: Vec3, b: Vec3, c: Vec3): void {
    for (const p of [a, b, c]) this.raise(this.column(p[0]), this.row(p[2]), p[1]);
    const area = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
    if (Math.abs(area) < 1e-9) return;
    const [i0, i1] = [this.column(Math.min(a[0], b[0], c[0])), this.column(Math.max(a[0], b[0], c[0]))];
    const [j0, j1] = [this.row(Math.min(a[2], b[2], c[2])), this.row(Math.max(a[2], b[2], c[2]))];
    for (let j = j0; j <= j1; j++) {
      const z = this.min[1] + (j + 0.5) * CELL;
      for (let i = i0; i <= i1; i++) {
        const x = this.min[0] + (i + 0.5) * CELL;
        const v = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / area;
        const w = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / area;
        if (v >= 0 && w >= 0 && v + w <= 1) this.raise(i, j, a[1] + (b[1] - a[1]) * v + (c[1] - a[1]) * w);
      }
    }
  }

  /** 이 자리 바로 위로 하늘이 트였나 */
  isOpen(x: number, y: number, z: number): boolean {
    const i = Math.floor((x - this.min[0]) / CELL);
    const j = Math.floor((z - this.min[1]) / CELL);
    if (i < 0 || j < 0 || i >= this.columns || j >= this.rows) return true;
    return this.top[j * this.columns + i] <= y + 0.05;
  }

  /** 이 자리 둘레가 하늘에 트인 정도: 0 깊은 지붕 아래 ~ 1 트인 마당. 처마를 지날 때 부드럽게 바뀐다 */
  openness([x, y, z]: Vec3): number {
    let open = 0;
    let total = 0;
    for (const [radius, weight] of RINGS) {
      const count = radius === 0 ? 1 : AROUND;
      for (let k = 0; k < count; k++) {
        const angle = (k / count) * Math.PI * 2;
        if (this.isOpen(x + Math.cos(angle) * radius, y, z + Math.sin(angle) * radius)) open += weight / count;
        total += weight / count;
      }
    }
    return open / total;
  }

  private column(x: number): number {
    return Math.max(0, Math.min(this.columns - 1, Math.floor((x - this.min[0]) / CELL)));
  }

  private row(z: number): number {
    return Math.max(0, Math.min(this.rows - 1, Math.floor((z - this.min[1]) / CELL)));
  }

  private raise(i: number, j: number, y: number): void {
    const at = j * this.columns + i;
    if (y > this.top[at]) this.top[at] = y;
  }
}
