import { CLOTH_SOLVER, HAND, type ClothShape } from './cloth';

/** 손이 하는 일: 왼쪽 단추로 끌면 구기기, 오른쪽 단추로 끌면 펴기 */
export type HandMode = 'crumple' | 'spread';

/** 이번 걸음의 손 (누르고 있는 단추와 천 위 가리키는 자리) */
export interface HandPress {
  mode: HandMode;
  x: number;
  z: number;
}

/** 천의 고정 걸음 하나에 손이 하는 일 (`ClothSim.advance`가 받는다) */
export interface ClothStep {
  readonly dt: number;
  readonly mode: HandMode | null;
  /** 붓 가운데 (x, z)와 이번 걸음에 손이 옮긴 몫 */
  readonly hand: readonly [number, number];
  readonly move: readonly [number, number];
  /** 모두 펴는 중 */
  readonly flatten: boolean;
  /** 천 전체가 옮겨 간 몫. 펴기는 이만큼 옮긴 펼친 자리로 되돌린다 */
  readonly drift: readonly [number, number];
  /** 손을 뗀 뒤 구김을 붙잡는 몫 (0~1, `CLOTH_SOLVER.hold`) */
  readonly calm: number;
}

/** 걸음마다 손이 옮길 수 있는 끝 (빠르게 휘둘러도 천이 터지지 않게) */
const MAX_MOVE = 0.03;

/**
 * 화면의 손 (docs/content/holo.md "손"): 누르는 동안 천 위 가리키는 자리를 붓 가운데로 구기거나 펴는 걸음을 짓는다. GPU와 DOM에 의존하지 않는다.
 * 구기기는 손이 옮긴 만큼 천을 끌고 간다. `flattenAll`은 `HAND.flattenSeconds` 동안 천 전체를 펼친 자리로 되돌린다.
 */
export class Hand {
  private last: { x: number; z: number } | null = null;
  private flatten = 0;
  private drift: [number, number] = [0, 0];
  private steps = 0;
  /** 손을 뗀 지 (초) */
  private released = 0;

  /** 모두 펴기를 시작한다 (두 번 누르기, 키) */
  flattenAll(): void {
    this.flatten = HAND.flattenSeconds;
  }

  get flattening(): boolean {
    return this.flatten > 0;
  }

  /** 고정 걸음 하나를 짓는다. `press`가 `null`이면 손을 뗐다 */
  step(cloth: ClothShape, dt: number, press: HandPress | null): ClothStep {
    if (this.steps++ % 12 === 0) this.drift = cloth.drift();
    let mx = 0;
    let mz = 0;
    if (press && this.last) {
      mx = press.x - this.last.x;
      mz = press.z - this.last.z;
      const m = Math.hypot(mx, mz);
      if (m > MAX_MOVE) {
        mx *= MAX_MOVE / m;
        mz *= MAX_MOVE / m;
      }
    }
    this.last = press ? { x: press.x, z: press.z } : null;
    const flatten = this.flatten > 0;
    if (flatten) this.flatten = Math.max(0, this.flatten - dt);
    this.released = press || flatten ? 0 : this.released + dt;
    const { holdDelay, holdFull } = CLOTH_SOLVER;
    const calm = Math.min(1, Math.max(0, (this.released - holdDelay) / (holdFull - holdDelay)));
    return { dt, mode: press?.mode ?? null, hand: press ? [press.x, press.z] : [0, 0], move: [mx, mz], flatten, drift: this.drift, calm };
  }
}
