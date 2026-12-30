/** 해변 좌표: 해안선이 비스듬한 판 위의 (u, v)를 월드 (x, z)로 옮긴다. 셰이더(`shoreMaterial.ts`)의 `rsCoords`와 같은 식이다 */
export const SHORE_ANGLE = 0.38;
/** 해안선 v = 0이 월드에서 놓이는 자리의 밀림 (v = z·cos + x·sin + SHORE_OFFSET) */
export const SHORE_OFFSET = 10;

/** 해안선을 따르는 길이 u, 바다에서 뭍으로 가는 거리 v → 월드 x, z */
export function shoreToWorld(u: number, v: number): [number, number] {
  const c = Math.cos(SHORE_ANGLE);
  const s = Math.sin(SHORE_ANGLE);
  const w = v - SHORE_OFFSET;
  return [u * c + w * s, -u * s + w * c];
}

/** 월드 x, z → 해변 좌표 (u, v) */
export function worldToShore(x: number, z: number): [number, number] {
  const c = Math.cos(SHORE_ANGLE);
  const s = Math.sin(SHORE_ANGLE);
  return [x * c - z * s, z * c + x * s + SHORE_OFFSET];
}

/** 걷는 사람이 오가는 길: 젖은 모래와 마른 모래의 경계 */
export const WALK = { v: 6.5, half: 15, speed: 0.9 } as const;

export interface Walker {
  /** 해안선을 따른 자리 */
  u: number;
  v: number;
  /** 가는 쪽 (+1: u가 커지는 쪽) */
  dir: 1 | -1;
  /** 걸음 박자 (라디안) */
  stride: number;
}

/**
 * `seconds`째 걷는 사람의 자리. 한쪽 끝까지 가서 돌아서 오가는 삼각파다 (끝에서 잠깐 서서 바다를 본다).
 */
export function walkerAt(seconds: number, pause = 2.5): Walker {
  const length = (WALK.half * 2) / WALK.speed;
  const cycle = 2 * (length + pause);
  const t = ((seconds % cycle) + cycle) % cycle;
  let u: number;
  let dir: 1 | -1;
  let moving = true;
  if (t < length) {
    u = -WALK.half + t * WALK.speed;
    dir = 1;
  } else if (t < length + pause) {
    u = WALK.half;
    dir = 1;
    moving = false;
  } else if (t < 2 * length + pause) {
    u = WALK.half - (t - length - pause) * WALK.speed;
    dir = -1;
  } else {
    u = -WALK.half;
    dir = -1;
    moving = false;
  }
  return { u, v: WALK.v, dir, stride: moving ? seconds * 5.2 : 0 };
}
