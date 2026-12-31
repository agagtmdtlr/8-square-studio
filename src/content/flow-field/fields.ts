import { curlNoise, sumFields, thomasAttractor, tornado, VectorField, vortexRing, type FieldFunction, type SurfaceBake } from '../../lib/vectorField';
import type { Vec3 } from '../../lib/math/math';
import { bakeBunny, bakeFace, bakeTeapot } from './shapes';

/** 필드 상자의 반 크기 (월드)와 축마다 격자점 수 */
export const FIELD_HALF_SIZE = 12;
export const FIELD_CELLS = 33;
/** 고른 필드에서 가장 긴 벡터 (제곱평균제곱근 1에 대해). 소용돌이 심이 혼자 너무 빠르지 않게 한다 */
const LONGEST = 2.6;

/** 다음 모양을 미리 굽는 데 프레임마다 쓰는 시간 (밀리초). 이미 흩어져 기다리는 중이면 더 쓴다 */
const BAKE_AHEAD_MS = 2;
const BAKE_WAITING_MS = 9;
/** 넘어가는 시간 가운데 흩어지는 몫. 나머지는 다시 모이는 시간 */
const SCATTER_SHARE = 0.4;

export interface FieldShape {
  readonly name: string;
  /** 화면의 조작 안내에 보이는 이름 */
  readonly label: string;
  /** 공간을 채우는 흐름. 격자에 한 번에 굽는다 */
  readonly flow?: () => FieldFunction;
  /** 표면을 따라 흐르는 모양. 나눠 굽는다 */
  readonly surface?: () => SurfaceBake;
}

/** 돌려 가며 보여 주는 모양 (차례대로, 숫자 키도 이 차례) */
export const FIELD_SHAPES: readonly FieldShape[] = [
  { name: 'teapot', label: '주전자', surface: bakeTeapot },
  {
    name: 'tornado',
    label: '회오리',
    flow: () => sumFields([1, tornado({ bottomRadius: 0.7, topRadius: 8.5, pull: 0.7, lift: 0.6, bottom: -FIELD_HALF_SIZE, top: FIELD_HALF_SIZE })], [0.12, curlNoise(11, 5)]),
  },
  { name: 'bunny', label: '토끼', surface: bakeBunny },
  { name: 'ring', label: '고리', flow: () => sumFields([1, vortexRing(6, 1.6, 2.2)], [0.02, curlNoise(5, 5)]) },
  { name: 'face', label: '얼굴', surface: bakeFace },
  { name: 'turbulence', label: '난류', flow: () => curlNoise(3, 6) },
  { name: 'attractor', label: '끌개', flow: () => thomasAttractor(2.6) },
];

export const emptyField = (): VectorField =>
  new VectorField({
    size: [FIELD_CELLS, FIELD_CELLS, FIELD_CELLS],
    min: [-FIELD_HALF_SIZE, -FIELD_HALF_SIZE, -FIELD_HALF_SIZE],
    max: [FIELD_HALF_SIZE, FIELD_HALF_SIZE, FIELD_HALF_SIZE],
  });

/** 공간을 채우는 흐름을 격자에 굽는다 */
export const bakeFlow = (flow: FieldFunction): VectorField => emptyField().fill(flow).normalize(LONGEST);

/**
 * 지금 흐르는 필드와 다음 모양으로 넘어가기 (docs/content/flowField.md). 넘어갈 때는 지금 모양에서 난류로 흩어졌다가(`out`)
 * 새 모양으로 모인다(`in`). 두 필드(`field`, `next`)와 섞는 몫(`blend`)만 내고 섞기는 파티클이 한다.
 * 새 모양이 아직 구워지지 않았으면 흩어진 채 기다린다. GPU와 DOM에 의존하지 않는다.
 */
export class FieldSequence {
  /** 지금 보이는 모양, 넘어가는 중이면 새 모양의 번호 */
  index: number;
  private stage: 'out' | 'in' | 'hold' = 'in';
  /** 단계가 지난 몫 (0~1) */
  private progress = 0;
  /** `out`에서 흩어지고 있는 모양 */
  private leaving: VectorField | null = null;
  /** 사람이 골라 빨리 넘어가는 중인가 */
  private picked = false;
  /** 다 넘어간 뒤 지난 시간 (초) */
  private held = 0;
  private readonly scatter = emptyField().fill(curlNoise(3, 6)).normalize(LONGEST);
  private readonly baked = new Map<number, VectorField>();
  private readonly bakes = new Map<number, SurfaceBake>();

  /** 흩어진 채로 시작해 첫 모양으로 모인다 */
  constructor(start = 0) {
    this.index = start % FIELD_SHAPES.length;
  }

  get name(): string {
    return FIELD_SHAPES[this.index].name;
  }

  get changing(): boolean {
    return this.stage !== 'hold';
  }

  /** 섞는 두 필드의 앞쪽 */
  get field(): VectorField {
    if (this.stage === 'out' && this.leaving) return this.leaving;
    return this.stage === 'hold' ? (this.baked.get(this.index) ?? this.scatter) : this.scatter;
  }

  /** 섞는 두 필드의 뒤쪽. 다 넘어갔으면 없다 */
  get next(): VectorField | null {
    if (this.stage === 'hold') return null;
    return this.stage === 'out' ? this.scatter : (this.baked.get(this.index) ?? null);
  }

  get blend(): number {
    if (!this.next) return 0;
    const t = this.progress;
    return t * t * (3 - 2 * t);
  }

  /** 표면 모양이 차지하는 몫 (0~1) */
  get surfaceShare(): number {
    const { next, blend } = this;
    return (this.field.surface ? 1 - blend : 0) + (next?.surface ? blend : 0);
  }

  /** 자리 하나의 벡터 (섞은 것) */
  sample(p: Vec3): Vec3 {
    const a = this.field.sample(p);
    const { next, blend } = this;
    if (!next || blend <= 0) return a;
    const b = next.sample(p);
    return [a[0] + (b[0] - a[0]) * blend, a[1] + (b[1] - a[1]) * blend, a[2] + (b[2] - a[2]) * blend];
  }

  /** 사람이 `steps`칸 뒤(음수면 앞)의 모양을 골랐다. 저절로 넘어갈 때보다 빨리 넘어간다 */
  turn(steps: number): void {
    this.pick(this.index + steps);
  }

  /** 사람이 `index`번 모양을 골랐다 */
  pick(index: number): void {
    this.show(index);
    this.picked = this.changing;
    this.held = 0;
  }

  /** `index`번 모양으로 넘어가기 시작한다. 모이는 중이었으면 그 자리에서 되돌아 흩어진다 */
  show(index: number): void {
    const target = ((index % FIELD_SHAPES.length) + FIELD_SHAPES.length) % FIELD_SHAPES.length;
    if (target === this.index) return;
    if (this.stage !== 'out') {
      const current = this.baked.get(this.index);
      this.progress = !current ? 1 : this.stage === 'hold' ? 0 : 1 - this.progress;
      this.leaving = current ?? this.scatter;
      this.stage = 'out';
    }
    this.index = target;
    this.held = 0;
  }

  /**
   * `holdSeconds`마다 저절로 넘긴다 (0이면 넘기지 않는다). `blendSeconds` 동안 흩어졌다 모이고, 사람이 고른 것은 `pickSeconds` 동안이다.
   * 멈춰 보이는 동안 나머지 모양을 다음 것부터 미리 구워, 어느 것을 골라도 기다리지 않게 한다.
   */
  step(dt: number, blendSeconds: number, holdSeconds: number, pickSeconds = blendSeconds): void {
    const seconds = Math.max(this.picked ? pickSeconds : blendSeconds, 1e-3);
    if (this.stage === 'hold') {
      for (let ahead = 1; ahead < FIELD_SHAPES.length; ahead++) {
        const index = (this.index + ahead) % FIELD_SHAPES.length;
        if (this.baked.has(index)) continue;
        this.bake(index, BAKE_AHEAD_MS);
        break;
      }
      this.held += dt;
      if (holdSeconds > 0 && this.held >= holdSeconds) this.show(this.index + 1);
      return;
    }
    const ready = this.bake(this.index, BAKE_WAITING_MS);
    if (this.stage === 'out') {
      this.progress = Math.min(1, this.progress + dt / (seconds * SCATTER_SHARE));
      if (this.progress < 1 || !ready) return;
      this.stage = 'in';
      this.leaving = null;
      this.progress = 0;
      return;
    }
    if (!ready) return;
    this.progress = Math.min(1, this.progress + dt / (seconds * (1 - SCATTER_SHARE)));
    if (this.progress < 1) return;
    this.stage = 'hold';
    this.picked = false;
    this.held = 0;
  }

  /** 지금 모양을 기다리지 않고 끝까지 굽는다 (단계 보기) */
  finish(): void {
    while (!this.bake(this.index, 1000));
  }

  /** `index`번 모양을 `milliseconds`쯤 굽는다. 다 구워졌으면 참 */
  private bake(index: number, milliseconds: number): boolean {
    if (this.baked.has(index)) return true;
    const { flow, surface } = FIELD_SHAPES[index];
    if (flow) this.baked.set(index, bakeFlow(flow()));
    if (surface) {
      let bake = this.bakes.get(index);
      if (!bake) this.bakes.set(index, (bake = surface()));
      if (!bake.step(milliseconds)) return false;
      this.baked.set(index, bake.field);
      this.bakes.delete(index);
    }
    return true;
  }
}
