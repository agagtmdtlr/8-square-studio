import type { Vec3 } from '../../../lib/math/math';

/** 천을 만드는 값 */
export interface CrumpleClothOptions {
  /** 한 변의 점 수 (격자는 `count × count`) */
  readonly count: number;
  /** 한 변의 길이 (월드 단위, 바닥 가운데에 놓인다) */
  readonly size: number;
  /** 천 두께의 절반: 바닥에서 이만큼 떠 있다 */
  readonly thickness: number;
}

/** 이 콘텐츠의 천 (2026-12-22 사용자 요청: 바닥에 놓인 홀로그래피 천) */
export const CLOTH_OPTIONS: CrumpleClothOptions = { count: 88, size: 4.4, thickness: 0.008 };

/** 풀이 값. 보이는 모양보다 놀이 규칙에 가까워 튜닝에 두지 않는다 */
export const CLOTH_SOLVER = {
  /** 한 걸음의 거리 제약 반복 수 */
  iterations: 6,
  /** 모두 펴는 동안의 반복 수 (천 전체가 깨어 있고, 펴기가 이미 제자리로 끈다) */
  flattenIterations: 2,
  /** 걸음마다 남기는 속도 몫 */
  damping: 0.986,
  /** 바닥에 닿은 점이 미끄러지는 몫을 줄이는 비율 (0 미끄러움 ~ 1 붙음) */
  friction: 0.8,
  /** 한 걸음에 이보다 덜 밀리는 바닥 점은 멈춘다 (정지 마찰) */
  grip: 0.003,
  /**
   * 구김 붙잡기: 한 걸음에 이보다 덜 움직인 점은 제자리에 둔다. 없으면 구김이 15초쯤이면 다 주저앉는다.
   * 손 둘레와 손을 뗀 직후에는 풀어 둔다. 손에서 `holdNear`~`holdFar`만큼 멀면 `hold`까지(끌면 따라오게 약하게),
   * 손을 뗀 지 `holdDelay`~`holdFull`초가 지나면 `holdRest`까지(모두 멈추게) 걸린다.
   */
  hold: 3e-4,
  holdRest: 5e-3,
  holdNear: 0.8,
  holdFar: 1.3,
  holdDelay: 0.3,
  holdFull: 1.2,
  /** 대각(어긋남)의 단단함. 작을수록 천이 비스듬히도 접힌다 */
  shear: 0.3,
  /** 한 칸 건너 굽힘의 단단함. 작을수록 잘게 접힌다 */
  bend: 0.5,
  /** 네 칸 건너 굽힘의 단단함. 클수록 접힘이 넓고 둥글다 */
  bendWide: 0.9,
  /** 접힌 자리가 그 모양을 기억하는 빠르기 (걸음마다 몫) */
  crease: 0.004,
  /** 천끼리 밀어내는 거리 (격자 간격 배) */
  separation: 0.72,
  /** 가벼운 천: 작을수록 접힘이 눌리지 않고 둥글게 선다 */
  gravity: 2,
} as const;

/** 화면의 손이 천에 하는 일 */
export const HAND = {
  /** 구기기 붓 반지름과 걸음마다 가운데로 모으는 몫 */
  crumpleRadius: 0.6,
  crumplePull: 0.03,
  /** 구길 때 들어 올리는 높이의 끝 (붓 가운데 기준) */
  crumpleLift: 0.3,
  /** 펴기 붓 반지름과 걸음마다 펼친 자리로 되돌리는 몫 */
  spreadRadius: 0.55,
  spreadPull: 0.08,
  /** 모두 펴기: 걸리는 시간(초)과 걸음마다 몫 */
  flattenSeconds: 1.8,
  flattenPull: 0.035,
} as const;

/** 광선이 천에 닿은 자리 */
export interface ClothHit {
  distance: number;
  point: Vec3;
}

/** 그리는 면에서 격자 한 칸을 한 방향으로 나누는 수 */
export const SURFACE_SPLIT = 3;
/** 그리는 면 한 변의 점 수 */
export const surfaceSide = (count: number): number => (count - 1) * SURFACE_SPLIT + 1;

/** 그리는 면의 삼각형 번호. 칸마다 대각을 엇갈려 접힌 줄이 톱니처럼 보이지 않게 한다 */
export function gridIndex(side: number): Uint32Array {
  const out = new Uint32Array((side - 1) * (side - 1) * 6);
  let k = 0;
  for (let j = 0; j < side - 1; j++) {
    for (let i = 0; i < side - 1; i++) {
      const a = j * side + i;
      const quad = (i + j) % 2 === 0 ? [a, a + side, a + 1, a + 1, a + side, a + side + 1] : [a, a + side, a + side + 1, a, a + side + 1, a + 1];
      for (const v of quad) out[k++] = v;
    }
  }
  return out;
}

/** 처음 모양 (점마다 `vec4f`): 조금 여유를 두고 살짝 물결진 채 내려놓아 부드러운 주름이 남는다 */
export function layOutCloth({ count, size, thickness }: CrumpleClothOptions): Float32Array {
  const spacing = size / (count - 1);
  const out = new Float32Array(count * count * 4);
  for (let j = 0; j < count; j++) {
    for (let i = 0; i < count; i++) {
      const x = -size / 2 + i * spacing;
      const z = -size / 2 + j * spacing;
      const y = thickness + 0.02 + 0.012 * (Math.sin(x * 3.1 + z * 1.9) + Math.sin(z * 4.7 - x * 1.3));
      out.set([x * 0.985, y, z * 0.988], (j * count + i) * 4);
    }
  }
  return out;
}

/**
 * CPU가 아는 천의 모양 (docs/content/holo.md "천"): GPU 시뮬레이션(`graphics/gpu/clothSim.ts`)에서 몇 프레임 늦게 읽어 온 점 자리.
 * 손이 누른 자리(`raycast`)와 천이 옮겨 간 몫(`drift`)만 여기서 잰다. GPU와 DOM에 의존하지 않는다.
 * 점 번호는 `j × count + i` (i가 +X, j가 +Z), 자리는 `pos`에 (x, y, z, 0)으로 끼운다.
 */
export class ClothShape {
  readonly count: number;
  readonly spacing: number;
  readonly thickness: number;
  readonly points: number;
  readonly pos: Float32Array;

  constructor(readonly options: CrumpleClothOptions = CLOTH_OPTIONS) {
    // GPU 풀이가 굽힘을 여덟 칸씩 둘로 갈라 푼다
    if (options.count % 8 !== 0) throw new Error(`천 한 변의 점 수는 8의 배수여야 합니다: ${options.count}`);
    this.count = options.count;
    this.spacing = options.size / (options.count - 1);
    this.thickness = options.thickness;
    this.points = options.count * options.count;
    this.pos = layOutCloth(options);
  }

  /** 새로 읽은 점 자리를 받는다. 지난번에서 가장 많이 움직인 거리를 돌려준다 */
  receive(points: Float32Array): number {
    let moved = 0;
    for (let p = 0; p < this.pos.length; p++) moved = Math.max(moved, Math.abs(points[p] - this.pos[p]));
    this.pos.set(points);
    return moved;
  }

  /** 천 전체가 펼친 자리에서 옮겨 간 몫 (x, z 평균). 펴기는 이만큼 옮긴 펼친 자리로 되돌린다. 펼친 자리의 평균은 0이다 */
  drift(): [number, number] {
    let x = 0;
    let z = 0;
    for (let p = 0; p < this.pos.length; p += 4) {
      x += this.pos[p];
      z += this.pos[p + 2];
    }
    return [x / this.points, z / this.points];
  }

  /** 광선이 천에 처음 닿는 자리 (앞뒤 면 모두). 붓이 넓어 두 칸씩 묶은 거친 면으로 충분하다. 누르는 동안 프레임마다 한 번 부른다 */
  raycast(origin: Vec3, direction: Vec3): ClothHit | null {
    const { pos, count: n } = this;
    let best = Infinity;
    const tri = (a: number, b: number, c: number) => {
      const t = rayTriangle(origin, direction, pos, a * 4, b * 4, c * 4);
      if (t !== null && t < best) best = t;
    };
    for (let j = 0; j < n - 1; j += 2) {
      const down = (Math.min(j + 2, n - 1) - j) * n;
      for (let i = 0; i < n - 1; i += 2) {
        const right = Math.min(i + 2, n - 1) - i;
        const a = j * n + i;
        tri(a, a + down, a + right);
        tri(a + right, a + down, a + down + right);
      }
    }
    if (best === Infinity) return null;
    return { distance: best, point: [origin[0] + direction[0] * best, origin[1] + direction[1] * best, origin[2] + direction[2] * best] };
  }

  /** 가장 높이 솟은 점의 높이 (확인·디버그) */
  highest(): number {
    let top = -Infinity;
    for (let p = 1; p < this.pos.length; p += 4) top = Math.max(top, this.pos[p]);
    return top;
  }

  /** 가로·세로 이웃 거리가 쉬는 길이에서 가장 늘어난 비 (1 둘레여야 천이 찢어지지 않는다) */
  maxStretch(): number {
    const { pos, count: n } = this;
    let worst = 0;
    const gap = (a: number, b: number) => (worst = Math.max(worst, Math.hypot(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]) / this.spacing));
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = (j * n + i) * 4;
        if (i < n - 1) gap(a, a + 4);
        if (j < n - 1) gap(a, a + n * 4);
      }
    }
    return worst;
  }
}

/** 광선-삼각형 (Möller–Trumbore). 닿으면 거리, 아니면 `null` */
function rayTriangle(o: Vec3, d: Vec3, p: Float32Array, a: number, b: number, c: number): number | null {
  const e1x = p[b] - p[a];
  const e1y = p[b + 1] - p[a + 1];
  const e1z = p[b + 2] - p[a + 2];
  const e2x = p[c] - p[a];
  const e2y = p[c + 1] - p[a + 1];
  const e2z = p[c + 2] - p[a + 2];
  const hx = d[1] * e2z - d[2] * e2y;
  const hy = d[2] * e2x - d[0] * e2z;
  const hz = d[0] * e2y - d[1] * e2x;
  const det = e1x * hx + e1y * hy + e1z * hz;
  if (Math.abs(det) < 1e-12) return null;
  const f = 1 / det;
  const sx = o[0] - p[a];
  const sy = o[1] - p[a + 1];
  const sz = o[2] - p[a + 2];
  const u = f * (sx * hx + sy * hy + sz * hz);
  if (u < 0 || u > 1) return null;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = f * (d[0] * qx + d[1] * qy + d[2] * qz);
  if (v < 0 || u + v > 1) return null;
  const t = f * (e2x * qx + e2y * qy + e2z * qz);
  return t > 1e-6 ? t : null;
}
