import { add, cross, dot, length, scale, sub, type Vec3 } from '../math/math';
import type { VectorField } from '../vectorField';

/** 표면에서 태어날 자리를 찾을 때 뽑아 보는 횟수와, 표면에서 이만큼 안이면 쓰는 거리 (월드) */
export const SPAWN_TRIES = 16;
export const SPAWN_BAND = 0.8;

/** 파티클 하나의 수 개수: 자리 xyz·나이, 속도 xyz·수명 (`vec4f` 둘) */
export const PARTICLE_STRIDE = 8;

/** 한 걸음에 넘기는 가장 긴 시간 (초). 탭을 떠났다 오거나 프레임이 크게 밀려도 필드를 건너뛰지 않는다 */
export const MAX_STEP_SECONDS = 1 / 20;

/** 파티클 움직임 값 */
export interface ParticleMotion {
  /** 필드 벡터 길이 1일 때의 빠르기 (월드/초) */
  readonly speed: number;
  /** 필드의 속도를 따라잡는 데 걸리는 시간 (초). 0에 가까우면 흐름을 그대로 타고, 크면 관성으로 바깥으로 밀린다 */
  readonly response: number;
  /** 수명의 범위 (초). 다하면 새 자리에서 다시 난다 */
  readonly life: readonly [number, number];
  /** 태어나는 곳: 필드 상자에 꼭 맞는 타원체의 몇 배 안 (0~1) */
  readonly spawn: number;
  /**
   * 필드에 매인 데서 풀려나는 몫 (0~1, 없으면 0). 0이면 필드를 그대로 타고, 커질수록 표면으로 끌려가는 힘이 풀리고
   * 필드 벡터 대신 잔잔한 소용돌이(`wander`)를 타고 떠다닌다. 1이면 끌어당김이 없다
   */
  readonly freedom?: number;
}

/** 다 풀려났을 때도 남는 필드의 몫 */
export const FREE_FLOW = 0.4;

/** 흐름을 휘젓는 붓: 눈에서 뻗은 시선 둘레의 파티클에 힘을 준다 */
export interface ParticleBrush {
  /** 붓의 굵기 (월드). 0이면 쓰지 않는다 */
  readonly radius: number;
  /** 붓 한가운데에서 필드가 물러나는 몫 (0~1) */
  readonly hold: number;
  readonly origin: Vec3;
  /** 시선 (단위 벡터) */
  readonly direction: Vec3;
  /** 시선이 움직이는 빠르기: 거리 1에서의 속도 (1/초). 먼 파티클일수록 크게 끌려간다 */
  readonly sweep: Vec3;
  /** 시선에서 바깥으로 미는 빠르기 (음수면 모은다, 월드/초) */
  readonly push: number;
  /** 시선 둘레로 돌리는 빠르기 (월드/초) */
  readonly swirl: number;
}

export const NO_BRUSH: ParticleBrush = { radius: 0, hold: 0, origin: [0, 0, 0], direction: [0, 0, -1], sweep: [0, 0, 0], push: 0, swirl: 0 };

export interface ParticleBounds {
  readonly min: Vec3;
  readonly max: Vec3;
}

/** 필드 하나 말고 더 줄 수 있는 것 */
export interface ParticleFlow {
  /** 넘어가는 중인 다음 필드와 그 몫 (0~1) */
  readonly next?: VectorField | null;
  readonly blend?: number;
  /** 이 상자를 벗어나면 다시 태어난다. 없으면 필드의 상자 */
  readonly bounds?: ParticleBounds | null;
  readonly brush?: ParticleBrush;
}

/**
 * 파티클 시뮬레이션의 CPU판 (docs/lib/particles.md). GPU판 `particles.wgsl.ts`와 같은 식이라 GPU 없이 움직임을 시험하고,
 * `tools/gpu/particles.gpucheck.ts`가 두 판을 견준다. 씬은 GPU판을 쓴다. 상태 배열은 0으로 시작하고, 첫 걸음에 모두 태어난다.
 */
export function stepParticles(state: Float32Array, field: VectorField, motion: ParticleMotion, dt: number, flow: ParticleFlow = {}): void {
  const keep = Math.exp(-dt / Math.max(motion.response, 1e-4));
  const { min, max } = flow.bounds ?? field;
  const blend = flow.next ? (flow.blend ?? 0) : 0;
  const main = flow.next && blend >= 0.5 ? flow.next : field;
  // 섞는 두 필드 가운데 표면 필드가 차지하는 몫
  const share = main.surface ? (main === field ? 1 - blend : blend) : 0;
  const read = (p: Vec3): Vec3 => {
    const a = field.sample(p);
    if (!flow.next || blend <= 0) return a;
    const b = flow.next.sample(p);
    return [a[0] + (b[0] - a[0]) * blend, a[1] + (b[1] - a[1]) * blend, a[2] + (b[2] - a[2]) * blend];
  };
  for (let i = 0; i * PARTICLE_STRIDE < state.length; i++) {
    const o = i * PARTICLE_STRIDE;
    const position: Vec3 = [state[o], state[o + 1], state[o + 2]];
    const life = state[o + 7];
    const age = state[o + 3] + dt;
    const outside = position.some((v, k) => v < min[k] || v > max[k]);
    if (life <= 0 || age >= life || outside) {
      spawn(state, i, main, read, motion, life <= 0);
      continue;
    }
    // 반 걸음 앞의 필드를 읽어(중점법) 굽은 흐름에서 바깥으로 새지 않게 한다
    const velocity: Vec3 = [state[o + 4], state[o + 5], state[o + 6]];
    const middle = add(position, scale(velocity, dt * 0.5));
    const wish = brushed(i, middle, scale(loosened(i, middle, read(middle), main, share, motion.freedom ?? 0), motion.speed), flow.brush ?? NO_BRUSH);
    for (let k = 0; k < 3; k++) {
      const v = wish[k] + (velocity[k] - wish[k]) * keep;
      state[o + k] = position[k] + v * dt;
      state[o + 4 + k] = v;
    }
    state[o + 3] = age;
  }
}

/** 필드의 제약을 푼다: 표면으로 끌어당기는 몫을 줄이고, 필드를 덜 따르는 대신 소용돌이를 더한다 */
function loosened(index: number, p: Vec3, flow: Vec3, main: VectorField, share: number, freedom: number): Vec3 {
  if (freedom <= 0) return flow;
  let v = flow;
  if (share > 0) {
    const n = outward(main, p);
    v = sub(v, scale(n, dot(v, n) * share * (1 - (1 - freedom) ** 2)));
  }
  return add(scale(v, 1 - (1 - FREE_FLOW) * freedom), scale(wander(p, (6.283185307 * pcg(index)) / 4294967296), freedom));
}

/** 크고 작은 소용돌이 둘을 겹친 흐름 (어디서도 모이거나 비지 않는 ABC 흐름). `phase`로 파티클마다 다른 길을 가, 형태가 통째로 휘지 않고 가장자리부터 풀린다 */
function wander(p: Vec3, phase: number): Vec3 {
  const swirl = (q: Vec3): Vec3 => [Math.sin(q[2]) + Math.cos(q[1]), Math.sin(q[0]) + Math.cos(q[2]), Math.sin(q[1]) + Math.cos(q[0])];
  const big = swirl([p[0] * 0.55 + phase, p[1] * 0.55 + phase, p[2] * 0.55 + phase]);
  const small = swirl([p[0] * 1.3 + phase * 3, p[1] * 1.3 + phase * 3, p[2] * 1.3 + phase * 3]);
  return add(scale(big, 0.5), scale(small, 0.25));
}

function brushed(index: number, p: Vec3, wish: Vec3, brush: ParticleBrush): Vec3 {
  if (brush.radius <= 0) return wish;
  const from = sub(p, brush.origin);
  const depth = dot(from, brush.direction);
  if (depth <= 0) return wish;
  const off = scale(sub(from, scale(brush.direction, depth)), 1 / brush.radius);
  const w = Math.exp(-dot(off, off));
  const force = add(add(scale(brush.sweep, depth), scale(off, brush.push)), scale(cross(brush.direction, off), brush.swirl));
  // 파티클마다 다르게 밀려 한 덩어리로 뭉치지 않고 흩날린다
  const loose = 0.25 + (1.25 * pcg(index)) / 4294967296;
  return add(scale(wish, 1 - w * brush.hold), scale(force, w * loose));
}

/** 표면의 바깥 방향: 격자 한 칸 폭으로 잰 거리의 기울기 */
function outward(field: VectorField, p: Vec3): Vec3 {
  const h = ((field.max[0] - field.min[0]) / (field.size[0] - 1)) * 0.75;
  const slope = (k: number): number => {
    const [a, b]: [number, number, number][] = [[...p], [...p]];
    a[k] += h;
    b[k] -= h;
    return field.sample4(a)[3] - field.sample4(b)[3];
  };
  const g: Vec3 = [slope(0), slope(1), slope(2)];
  return scale(g, 1 / Math.max(length(g), 1e-6));
}

const bits = new DataView(new ArrayBuffer(4));
const floatBits = (v: number): number => {
  bits.setFloat32(0, v);
  return bits.getUint32(0);
};

/** PCG 해시: 32비트 수 → 고르게 흩어진 32비트 수 */
function pcg(v: number): number {
  const s = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  const w = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
}

/** 새 자리에서 다시 난다. 번호와 죽은 자리로 난수를 만들어 되풀이마다 다른 곳에 난다. `first`면 나이를 흩어 한꺼번에 죽지 않게 한다 */
function spawn(state: Float32Array, index: number, field: VectorField, read: (p: Vec3) => Vec3, motion: ParticleMotion, first: boolean): void {
  const o = index * PARTICLE_STRIDE;
  let seed = (pcg(index) ^ floatBits(state[o]) ^ pcg(floatBits(state[o + 2]))) >>> 0;
  const random = () => (seed = pcg(seed)) / 4294967296;
  const { min, max } = field;
  let position: Vec3;
  if (field.surface) {
    position = [0, 0, 0];
    let nearest = Infinity;
    for (let i = 0; i < SPAWN_TRIES; i++) {
      const p: Vec3 = [min[0] + (max[0] - min[0]) * random(), min[1] + (max[1] - min[1]) * random(), min[2] + (max[2] - min[2]) * random()];
      const d = Math.abs(field.sample4(p)[3]);
      if (d < nearest) [position, nearest] = [p, d];
      if (d < SPAWN_BAND) break;
    }
    for (let i = 0; i < 2; i++) position = sub(position, scale(outward(field, position), field.sample4(position)[3]));
  } else {
    const up = random() * 2 - 1;
    const turn = random() * Math.PI * 2;
    const r = Math.cbrt(random()) * motion.spawn;
    const flat = Math.sqrt(Math.max(0, 1 - up * up));
    const unit = [Math.cos(turn) * flat, up, Math.sin(turn) * flat];
    position = unit.map((u, k) => (min[k] + max[k]) / 2 + ((max[k] - min[k]) / 2) * u * r) as unknown as Vec3;
  }
  const life = motion.life[0] + (motion.life[1] - motion.life[0]) * random();
  const v = read(position);
  state.set([...position, first ? random() * life : 0, v[0] * motion.speed, v[1] * motion.speed, v[2] * motion.speed, life], o);
}
