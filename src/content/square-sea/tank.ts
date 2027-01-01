import { add, clamp, dot, normalize, scale, sub, type Vec3 } from '../../lib/math/math';

/** 수조 안쪽의 계산 칸 수 (x, y, z). 벽 바깥의 여유 칸은 뺀 수다 */
export const TANK_CELLS = [72, 46, 40] as const;
/** 계산 칸 한 변의 길이 (m) */
export const CELL = 0.035;
/** 수조 안쪽의 크기 (m) */
export const TANK_SIZE: Vec3 = [TANK_CELLS[0] * CELL, TANK_CELLS[1] * CELL, TANK_CELLS[2] * CELL];
/** 시뮬레이션의 시간 단위가 1초에 몇 번 흐르나. 걸음 하나는 `STEP_TIME` 단위다 */
export const TIME_PER_SECOND = 30;
export const STEP_TIME = 0.2;
/** 한 프레임에 도는 걸음의 위쪽 한계 (느린 기기에서는 물이 느려질 뿐 밀리지 않는다) */
export const MAX_STEPS = 5;
/** m/s² → 칸/단위² */
const ACCELERATION = 1 / (CELL * TIME_PER_SECOND * TIME_PER_SECOND);
/** m/s → 칸/단위 */
const VELOCITY = 1 / (CELL * TIME_PER_SECOND);

/** 가장 많이 기울어지는 각 (라디안) */
const MAX_TILT = 0.3;
/** 기울기와 밀기를 따라가는 빠르기 (1/초) */
const TILT_FOLLOW = 5;
const SHOVE_FOLLOW = 9;
/** 한 번 밀 때 수조가 옮겨 가는 거리 (m)와 머무는 시간 (초) */
const SHOVE_REACH = 0.32;
const SHOVE_SECONDS = 0.28;
/** 젓는 빠르기의 위쪽 한계 (m/s) */
const FASTEST_STIR = 2.4;

export interface RockSettings {
  /** 저절로 기우는 각 (도) */
  readonly degrees: number;
  /** 한 번 갔다 오는 시간 (초) */
  readonly seconds: number;
  /** 중력 (m/s²) */
  readonly gravity: number;
}

/** 물을 젓는 막대: 수조 좌표(m)의 직선과 속도(칸/단위), 세기 0~1 */
export interface Stir {
  readonly origin: Vec3;
  readonly direction: Vec3;
  readonly velocity: Vec3;
  readonly hold: number;
}

const NO_STIR: Stir = { origin: [0, 0, 0], direction: [0, 0, 1], velocity: [0, 0, 0], hold: 0 };

/**
 * 물이 담긴 수조의 놀이 상태 (docs/content/squareSea.md): 기울기, 밀기, 젓는 막대. 물 자체는 GPU가 갖고(`graphics/gpu/waterSim.ts`)
 * 여기서는 물이 느끼는 힘만 정한다. 수조 좌표는 바닥 한가운데가 원점이고 축은 수조와 함께 기운다. GPU와 DOM에 의존하지 않는다.
 */
export class Tank {
  roll = 0;
  pitch = 0;
  /** 밀려서 옮겨 간 자리 (m, 월드 x) */
  offset = 0;
  /** 수조 좌표에서 물이 느끼는 가속도 (칸/단위²) */
  force: Vec3 = [0, 0, 0];
  stir: Stir = NO_STIR;
  private steer = { roll: 0, pitch: 0 };
  private wish = { roll: 0, pitch: 0 };
  private velocity = 0;
  private shoveLeft = 0;
  private shoveSide = -1;
  private clock = 0;
  private lastGrip: Vec3 | null = null;

  /** 기울이는 조작 (-1~1). `roll`이 +면 오른쪽이, `pitch`가 +면 앞쪽이 내려간다 */
  tilt(roll: number, pitch: number): void {
    this.wish = { roll: -clamp(roll, -1, 1) * MAX_TILT, pitch: clamp(pitch, -1, 1) * MAX_TILT };
  }

  /** 수조를 옆으로 홱 민다. 부를 때마다 반대쪽으로 민다 */
  shove(): void {
    this.shoveSide = -this.shoveSide;
    this.shoveLeft = SHOVE_SECONDS;
  }

  /** 수조의 세 축 (월드 좌표) */
  get axes(): readonly [Vec3, Vec3, Vec3] {
    const [cr, sr, cp, sp] = [Math.cos(this.roll), Math.sin(this.roll), Math.cos(this.pitch), Math.sin(this.pitch)];
    return [
      [cr, sr, 0],
      [-sr * cp, cr * cp, sp],
      [sr * sp, -cr * sp, cp],
    ];
  }

  get center(): Vec3 {
    return [this.offset, 0, 0];
  }

  /** 월드 방향을 수조 좌표로 */
  turnIn(v: Vec3): Vec3 {
    const [x, y, z] = this.axes;
    return [dot(v, x), dot(v, y), dot(v, z)];
  }

  /** 월드 자리를 수조 좌표로 */
  pointIn(p: Vec3): Vec3 {
    return this.turnIn(sub(p, this.center));
  }

  /** 시선(월드)이 수조 상자에 닿나 */
  hit(origin: Vec3, direction: Vec3): boolean {
    const o = this.pointIn(origin);
    const d = this.turnIn(direction);
    let near = 0;
    let far = Infinity;
    for (let a = 0; a < 3; a++) {
      const low = a === 1 ? 0 : -TANK_SIZE[a] / 2;
      const inverse = 1 / (Math.abs(d[a]) < 1e-9 ? 1e-9 : d[a]);
      const t0 = (low - o[a]) * inverse;
      const t1 = (low + TANK_SIZE[a] - o[a]) * inverse;
      near = Math.max(near, Math.min(t0, t1));
      far = Math.min(far, Math.max(t0, t1));
    }
    return near < far;
  }

  /** 시선(월드)을 막대 삼아 젓는다. 놓았으면 `null`. 막대의 속도는 수조 한가운데 깊이에서 시선이 옮겨 간 빠르기다 */
  grip(ray: { readonly origin: Vec3; readonly direction: Vec3 } | null, seconds: number): void {
    if (!ray || seconds <= 0) {
      if (!ray) {
        this.lastGrip = null;
        this.stir = NO_STIR;
      }
      return;
    }
    const origin = this.pointIn(ray.origin);
    const direction = normalize(this.turnIn(ray.direction));
    const reach = dot(sub([0, TANK_SIZE[1] * 0.35, 0], origin), direction);
    const at = add(origin, scale(direction, reach));
    const moved = this.lastGrip ? scale(sub(at, this.lastGrip), 1 / seconds) : ([0, 0, 0] as Vec3);
    this.lastGrip = at;
    const speed = Math.hypot(...moved);
    const limited = scale(moved, (speed > FASTEST_STIR ? FASTEST_STIR / speed : 1) * VELOCITY);
    // 마우스는 띄엄띄엄 움직이므로 부드럽게 따라간다
    const k = 1 - Math.exp(-seconds / 0.05);
    this.stir = { origin, direction, velocity: add(this.stir.velocity, scale(sub(limited, this.stir.velocity), k)), hold: this.stir.hold + (1 - this.stir.hold) * k };
  }

  step(seconds: number, settings: RockSettings): void {
    if (seconds <= 0) return;
    this.clock += seconds;
    const k = 1 - Math.exp(-TILT_FOLLOW * seconds);
    this.steer.roll += (this.wish.roll - this.steer.roll) * k;
    this.steer.pitch += (this.wish.pitch - this.steer.pitch) * k;
    const rock = (settings.degrees * Math.PI) / 180;
    const phase = (this.clock * 2 * Math.PI) / settings.seconds;
    this.roll = this.steer.roll + rock * Math.sin(phase);
    this.pitch = this.steer.pitch + rock * 0.45 * Math.sin(phase * 0.73 + 1);

    // 밀기: 목표 자리로 가는 임계 감쇠 스프링. 물은 수조의 가속도를 거꾸로 느낀다
    this.shoveLeft = Math.max(0, this.shoveLeft - seconds);
    const goal = this.shoveLeft > 0 ? this.shoveSide * SHOVE_REACH : 0;
    const before = this.velocity;
    const parts = Math.ceil(seconds / (1 / 240));
    for (let i = 0; i < parts; i++) {
      const dt = seconds / parts;
      this.velocity += (SHOVE_FOLLOW * SHOVE_FOLLOW * (goal - this.offset) - 2 * SHOVE_FOLLOW * this.velocity) * dt;
      this.offset += this.velocity * dt;
    }
    const felt: Vec3 = [-(this.velocity - before) / seconds, -settings.gravity, 0];
    this.force = scale(this.turnIn(felt), ACCELERATION);
  }
}

/** 시작할 때 물이 놓인 자리 (칸): 수조 왼쪽에 세운 물기둥. 놓자마자 무너지며 첫 물결을 만든다 */
export const START_COLUMN = { min: [0.1, 0.1, 0.1], max: [36, 44, 39.9] } as const;
/** 칸 하나에 든 입자 수 (쉬는 밀도) */
export const REST_DENSITY = 2.6;

/** 물기둥을 채우는 입자의 자리 (칸 좌표, x y z 차례). 격자에 놓고 조금씩 흩뜨린다 */
export function startPositions(random: () => number = seeded(7)): Float32Array {
  const spacing = Math.cbrt(1 / REST_DENSITY);
  const { min, max } = START_COLUMN;
  const counts = min.map((low, a) => Math.floor((max[a] - low) / spacing));
  const out = new Float32Array(counts[0] * counts[1] * counts[2] * 3);
  let at = 0;
  for (let z = 0; z < counts[2]; z++)
    for (let y = 0; y < counts[1]; y++)
      for (let x = 0; x < counts[0]; x++)
        for (const [a, i] of [x, y, z].entries()) out[at++] = min[a] + (i + 0.5 + (random() - 0.5) * 0.5) * spacing;
  return out;
}

/** 씨앗이 정해진 난수 (늘 같은 물기둥) */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

