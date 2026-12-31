import type { Vec3 } from '../../../lib/math/math';
import { createRandom } from '../../../lib/math/random';
import { BurstPhysics, type BurstEngine } from './burstPhysics';
import { materialPicker } from './materials';
import { MESH_SHAPE_KINDS, SHAPE_KINDS, type SphereField, type SphereFieldSpec } from './sphereField';

/** 폭발 한 번을 정하는 값 (튜닝 `burst` 페이지) */
export interface BurstSpec {
  /** 폭발 한 번에 생기는 개체 수 */
  count: number;
  /** 부딪히지 않을 때 가장 멀리 퍼지는 거리 */
  reach: number;
  /** 터져서 거의 멈출 때까지 (초) */
  seconds: number;
  /** 부딪힌 뒤 되튀는 몫 (0~1). 없으면 0 */
  bounce?: number;
}

/** 퍼지는 시간 가운데 개체들이 차례로 태어나는 몫. 나머지 시간에 제 자리까지 간다 */
const EMIT_SHARE = 0.2;
/** 제 자리까지 가는 시간 가운데 크기가 다 자라는 몫 */
const GROW_SHARE = 0.35;
/** 제 자리까지 가는 시간이 빠르기가 잦아드는 시간(1/drag)의 몇 배인가. 4면 그때까지 98%를 간다 */
const SLOWDOWN = 4;
/** 늦어도 `seconds`의 이 배 안에 모두 재운다 */
const LIFE = 2.5;
/** 태어날 때 한 점에 겹치지 않게 제 방향으로 떼어 두는 거리 */
const APART = 0.05;
/** 폭발의 색 말고 다음 팔레트 색을 섞는 몫 */
const SECOND_COLOR_SHARE = 0.25;

/**
 * 클릭 폭발로 생긴 개체 (docs/content/spheres.md "클릭 폭발"). 한 점에서 태어나 사방으로 빠르게 퍼지며 서로 부딪혀 밀려나고, 느려져 멈춘 뒤에도 들판에 남는다.
 * 움직임과 충돌은 `BurstPhysics`가 푼다.
 * 자리를 `capacity`개 미리 잡아 돌려 쓴다: 다 차면 가장 오래된 개체부터 새 개체로 바뀐다.
 * 자리마다 모양이 정해져 있어 그리는 층이 모양별 버퍼를 처음에 한 번만 잡는다. GPU와 DOM에 의존하지 않는다.
 */
export class BurstPool {
  readonly field: SphereField;
  /** `SHAPE_KINDS` 번호마다의 자리 수 */
  readonly kindCapacity: readonly number[];
  /** `SHAPE_KINDS` 번호마다 생긴 개체 수 */
  readonly kindCount: number[];
  /** 생긴 개체 수. 개체는 앞 `count`자리에 있다 */
  count = 0;
  /** 자리·크기가 바뀔 때마다 오른다. 층이 다시 모을지 본다 */
  version = 0;

  private readonly random: () => number;
  private readonly pickMaterial: (u: number) => number;
  private readonly physics: BurstEngine;
  private bounce = 0;
  private cursor = 0;
  private bursts = 0;

  /**
   * @param obstacles 부딪히지만 움직이지 않는 개체들 (들판의 `bounds`)
   * @param engine 충돌을 푸는 것. 기본은 이 스레드에서 바로 푼다
   */
  constructor(
    readonly capacity: number,
    private readonly look: Pick<SphereFieldSpec, 'seed' | 'radius' | 'shapeShare' | 'palette' | 'materialWeights'>,
    obstacles: readonly Float32Array[] = [],
    engine: (capacity: number, maxRadius: number, obstacles: readonly Float32Array[]) => BurstEngine = (...args) => new BurstPhysics(...args),
  ) {
    this.random = createRandom(look.seed ^ 0xb0057);
    this.pickMaterial = materialPicker(look.materialWeights ?? [1]);
    const kinds = new Uint8Array(capacity);
    const perKind = new Array<number>(SHAPE_KINDS.length).fill(0);
    for (let i = 0; i < capacity; i++) {
      kinds[i] = this.random() < look.shapeShare ? 1 + Math.floor(this.random() * MESH_SHAPE_KINDS.length) : 0;
      perKind[kinds[i]]++;
    }
    this.kindCapacity = perKind;
    this.kindCount = new Array<number>(SHAPE_KINDS.length).fill(0);
    this.field = {
      bounds: new Float32Array(capacity * 4),
      kinds,
      rotations: new Float32Array(capacity * 4),
      colors: new Uint8Array(capacity * 4),
      materials: new Uint8Array(capacity),
    };
    this.physics = engine(capacity, look.radius[1], obstacles);
  }

  /** 아직 움직이는 개체가 있는가 */
  get moving(): boolean {
    return this.physics.moving;
  }

  /** 움직이는 개체 수 */
  get movingCount(): number {
    return this.physics.movingCount;
  }

  /** `origin`에서 터뜨린다. 폭발마다 팔레트 색을 차례로 쓴다 */
  explode(origin: Vec3, spec: BurstSpec): void {
    const count = Math.min(this.capacity, Math.max(0, Math.floor(spec.count)));
    if (count === 0) return;
    const { random, field, physics } = this;
    const { palette } = this.look;
    const [radiusMin, radiusMax] = this.look.radius;
    const id = ++this.bursts;
    const seconds = Math.max(0.05, spec.seconds);
    const travelSeconds = seconds * (1 - EMIT_SHARE);
    const drag = SLOWDOWN / travelSeconds;
    this.bounce = Math.min(1, Math.max(0, spec.bounce ?? 0));
    const main = palette[(id - 1) % palette.length];
    const second = palette[id % palette.length];
    for (let n = 0; n < count; n++) {
      const i = (this.cursor + n) % this.capacity;
      if (i >= this.count) this.kindCount[field.kinds[i]]++;
      const at = i * 4;
      // 구 위에 고른 방향. 거리도 고르게 뽑아 가운데가 빽빽하고 바깥이 성기다
      const y = random() * 2 - 1;
      const turn = random() * 2 * Math.PI;
      const ring = Math.sqrt(1 - y * y);
      const distance = spec.reach * (0.12 + 0.88 * random());
      const dx = ring * Math.cos(turn);
      const dz = ring * Math.sin(turn);
      const u = random();
      physics.launch(i, {
        x: origin[0] + dx * APART,
        y: origin[1] + y * APART,
        z: origin[2] + dz * APART,
        vx: dx * distance * drag,
        vy: y * distance * drag,
        vz: dz * distance * drag,
        radius: radiusMin + (radiusMax - radiusMin) * u * u * u,
        delay: random() * EMIT_SHARE * seconds,
        grow: GROW_SHARE * travelSeconds,
        life: LIFE * seconds,
        drag,
      });
      field.bounds[at] = origin[0];
      field.bounds[at + 1] = origin[1];
      field.bounds[at + 2] = origin[2];
      field.bounds[at + 3] = 0;
      // 고르게 퍼진 무작위 회전 (Shoemake)
      const a = random();
      const b = random() * 2 * Math.PI;
      const c = random() * 2 * Math.PI;
      field.rotations[at] = Math.sqrt(1 - a) * Math.sin(b);
      field.rotations[at + 1] = Math.sqrt(1 - a) * Math.cos(b);
      field.rotations[at + 2] = Math.sqrt(a) * Math.sin(c);
      field.rotations[at + 3] = Math.sqrt(a) * Math.cos(c);
      const color = random() < SECOND_COLOR_SHARE ? second : main;
      const shade = 0.82 + 0.18 * random();
      for (let k = 0; k < 3; k++) field.colors[at + k] = Math.round(Math.min(1, color[k] * shade) * 255);
      field.colors[at + 3] = Math.floor(random() * 256);
      field.materials[i] = this.pickMaterial(random());
    }
    this.count = Math.max(this.count, Math.min(this.capacity, this.cursor + count));
    this.cursor = (this.cursor + count) % this.capacity;
    this.version++;
  }

  /** 시간을 `dt`초 보낸다. 충돌과 자리는 `update`가 쓴다 (고정 걸음마다 다시 풀지 않게) */
  step(dt: number): void {
    this.physics.advance(dt);
  }

  /** 밀린 시간만큼 충돌을 풀고 움직이는 개체의 자리와 크기를 쓴다. 프레임마다 한 번 부른다 */
  update(): void {
    if (!this.physics.moving) return;
    this.physics.update(this.field.bounds, this.bounce);
    this.version++;
  }

  dispose(): void {
    this.physics.dispose();
  }
}
