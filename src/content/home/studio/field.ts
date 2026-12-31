import type { CameraView } from '../../../runtime/frame';
import { TUNED } from './tuning';

/**
 * 첫 화면의 끝없는 블록 밭 (GPU 없이 계산해 테스트한다). 정사각 블록이 거의 틈 없이 화면 끝까지 이어진다.
 * 높이는 휘어진 물결 둘을 겹친 목표를 칸마다 다른 스프링이 따라가 정한다: 칸마다 조금 늦고, 넘쳤다가 가라앉는다.
 */

/** 블록 간격 (틈 포함). 블록 한 변은 `BLOCK` */
export const PITCH = 1;
export const BLOCK = 0.986;
/** 기억하는 칸 수 (한 변). 화면에 보이는 범위보다 넓어야 한다 */
const MEMORY = 192;
const MAX_STEP = 1 / 60;

export type Point = { readonly x: number; readonly z: number };

/** 칸마다 정해진 난수 (0~1) */
export function cellNoise(i: number, j: number, seed = 0): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 물마루: 빨리 솟고 천천히 가라앉으며, 골에서 오래 쉰다 (0~1) */
export function crest(phase: number): number {
  return ((Math.sin(phase + 0.55 * Math.cos(phase)) + 1) / 2) ** 1.9;
}

/** 칸 (i, j)가 시각 t(초)에 따라가는 높이 (기본값에서 0 ~ 약 2.2) */
export function targetHeight(i: number, j: number, t: number): number {
  const late = t - cellNoise(i, j) * 0.35;
  // 물결이 곧은 줄로 지나가지 않게 자리를 휜다
  const x = i + 1.9 * Math.sin(j * 0.19 + late * 0.23) + 0.8 * Math.sin(j * 0.41 - late * 0.31);
  const z = j + 1.9 * Math.sin(i * 0.15 - late * 0.19) + 0.8 * Math.sin(i * 0.37 + late * 0.27);
  const swell = 0.6 + 0.4 * Math.sin(x * 0.09 - z * 0.12 + late * 0.24);
  const main = crest(0.4 * x + 0.24 * z - late * 0.95);
  const cross = crest(-0.21 * x + 0.36 * z - late * 0.62 + 1.7);
  return TUNED.motion.height * swell * (main + 0.55 * cross) + cellNoise(i, j, 1) * 0.07;
}

interface Ripple {
  readonly x: number;
  readonly z: number;
  age: number;
}

/** 블록 높이의 상태. 자리는 밭 좌표 (블록 (i, j)의 가운데가 (i, j)) */
export class BlockField {
  time = 0;
  private readonly heights = new Float32Array(MEMORY * MEMORY);
  private readonly speeds = new Float32Array(MEMORY * MEMORY);
  /** 자리에 든 칸 번호 (다른 칸이면 새로 시작한다) */
  private readonly owners = new Int32Array(MEMORY * MEMORY * 2).fill(0x7fffffff);
  private ripples: Ripple[] = [];

  height(i: number, j: number): number {
    return this.heights[this.slot(i, j)];
  }

  /** 누른 자리에서 물결 고리가 퍼진다 (화면 자리) */
  tap(at: Point): void {
    this.ripples = [...this.ripples.slice(-5), { x: at.x, z: at.z, age: 0 }];
  }

  /** 화면 범위의 블록을 `seconds`만큼 움직인다. `pointer`는 화면 자리 */
  advance(seconds: number, range: CellRange, pointer: Point | null): void {
    const total = Math.min(Math.max(seconds, 0), 0.1);
    const steps = Math.max(1, Math.ceil(total / MAX_STEP));
    for (let s = 0; s < steps; s++) this.step(total / steps, range, pointer);
  }

  private step(dt: number, range: CellRange, pointer: Point | null): void {
    this.time += dt * TUNED.motion.speed;
    for (const ripple of this.ripples) ripple.age += dt;
    this.ripples = this.ripples.filter((r) => r.age < 5);
    const cells = this.cells(range);
    for (let i = cells.i0; i <= cells.i1; i++) {
      for (let j = cells.j0; j <= cells.j1; j++) {
        const k = this.slot(i, j);
        const goal = targetHeight(i, j, this.time) + this.touch(i, j, pointer);
        const stiffness = 26 + 30 * cellNoise(i, j, 2);
        const damping = 2 * (0.42 + 0.2 * cellNoise(i, j, 3)) * Math.sqrt(stiffness);
        this.speeds[k] += ((goal - this.heights[k]) * stiffness - this.speeds[k] * damping) * dt;
        this.heights[k] += this.speeds[k] * dt;
      }
    }
  }

  /** 화면 범위를 덮는 칸 번호 */
  cells(range: CellRange): { i0: number; i1: number; j0: number; j1: number } {
    return {
      i0: Math.floor(range.x0),
      i1: Math.ceil(range.x1),
      j0: Math.floor(range.z0),
      j1: Math.ceil(range.z1),
    };
  }

  private touch(i: number, j: number, pointer: Point | null): number {
    let lift = 0;
    if (pointer) {
      const d = Math.hypot(i - pointer.x, j - pointer.z);
      lift += 0.85 * Math.exp(-(d * d) / 4.5);
    }
    for (const r of this.ripples) {
      const away = Math.hypot(i - r.x, j - r.z) - r.age * 5.5;
      lift += 1.1 * Math.exp(-(away * away) / 1.4) * Math.exp(-r.age * 0.9);
    }
    return lift;
  }

  private slot(i: number, j: number): number {
    const k = (((i % MEMORY) + MEMORY) % MEMORY) * MEMORY + (((j % MEMORY) + MEMORY) % MEMORY);
    if (this.owners[k * 2] !== i || this.owners[k * 2 + 1] !== j) {
      this.owners[k * 2] = i;
      this.owners[k * 2 + 1] = j;
      this.heights[k] = targetHeight(i, j, this.time);
      this.speeds[k] = 0;
    }
    return k;
  }
}

/** 화면 자리의 네모 범위 */
export interface CellRange {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

/** 화면 점(NDC)에서 쏜 광선이 높이 `y`인 평면에 닿는 자리. 닿지 않으면 null */
export function planePoint(camera: CameraView, ndcX: number, ndcY: number, aspect: number, y = 0): Point | null {
  type V = readonly [number, number, number];
  const unit = (v: V): V => {
    const l = Math.hypot(...v);
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const [px, py, pz] = camera.position;
  const forward = unit([camera.target[0] - px, camera.target[1] - py, camera.target[2] - pz]);
  const right = unit(cross(forward, [camera.up[0], camera.up[1], camera.up[2]]));
  const up = cross(right, forward);
  const h = Math.tan(camera.fovY / 2);
  const ray = (k: 0 | 1 | 2) => forward[k] + right[k] * ndcX * h * aspect + up[k] * ndcY * h;
  if (ray(1) >= -1e-4) return null;
  const s = (y - py) / ray(1);
  return { x: px + ray(0) * s, z: pz + ray(2) * s };
}

/** 화면을 덮는 범위: 네 구석이 블록의 가장 낮은 면과 가장 높은 면에 닿는 자리를 모두 담는다 */
export function visibleRange(camera: CameraView, aspect: number): CellRange {
  const points = [-0.4, 2.8].flatMap((y) => [-1, 1].flatMap((nx) => [-1, 1].map((ny) => planePoint(camera, nx, ny, aspect, y))));
  const seen = points.filter((p): p is Point => p !== null);
  const xs = seen.map((p) => p.x);
  const zs = seen.map((p) => p.z);
  return { x0: Math.min(...xs) - 1, x1: Math.max(...xs) + 1, z0: Math.min(...zs) - 1, z1: Math.max(...zs) + 1 };
}

/** 칸이 화면에 걸리는지. 여유를 둬 화면 밖 블록의 그림자도 남는다 */
export function viewTest(camera: CameraView, aspect: number, margin = 3.5): (x: number, z: number) => boolean {
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => planePoint(camera, x, y, aspect, 1));
  if (corners.some((p) => p === null)) return () => true;
  const at = corners as Point[];
  const sides = at.map((a, k) => {
    const b = at[(k + 1) % 4];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    return { x: a.x, z: a.z, nx: -(b.z - a.z) / l, nz: (b.x - a.x) / l };
  });
  return (x, z) => sides.every((s) => (x - s.x) * s.nx + (z - s.z) * s.nz > -margin);
}
