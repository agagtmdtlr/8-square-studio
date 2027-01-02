import { Geometry } from '../../../lib/geometry';
import { noise, pick } from './heap';
import { BED, BEDS, CURB, POOL, WALL } from './layout';
import { floorRise } from './pavement';
import { type LeafTip, pondPlants } from './plants';
import { soilHeight } from './soil';

/** 잎 끝에서 맺혀 떨어지는 물방울의 자리 (docs/content/ripplePond.md "잎 끝의 물방울"). GPU와 DOM에 의존하지 않는다 */
export interface LeafDrip {
  /** 잎 끝. 셰이더가 잎과 같은 식으로 흔든다 */
  readonly at: readonly [number, number, number];
  /** 떨어지는 시간 (초) */
  readonly fall: number;
  /** 1초에 떨어지는 수 */
  readonly rate: number;
  /** 제 박자 0~1 */
  readonly phase: number;
  /** 튜닝의 양이 이보다 커야 보인다 (0~1, 기본 양은 0.5) */
  readonly rank: number;
  /** 닿는 곳: 물결이 이는 물, 튀는 돌, 스미는 흙 */
  readonly onto: 'water' | 'stone' | 'soil';
}

/** 물결을 일으키는 잎은 이 박자로만 떨어뜨린다 (`RainSplashes`가 낙숫물과 같은 식으로 셈한다) */
const RIPPLE_RATE = 0.5;
/** 물결을 일으키는 잎의 수. 물결의 칸이 넘치지 않게 묶는다 */
const MOST_RIPPLING = 8;
const CELL = 0.16;

/** 그 자리에서 물방울이 닿는 높이와 바탕 */
function under(x: number, z: number): { y: number; onto: LeafDrip['onto'] } {
  const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, by: number) => x > b.minX - by && x < b.maxX + by && z > b.minZ - by && z < b.maxZ + by;
  if (inside(POOL, 0)) return { y: 0, onto: 'water' };
  if (inside(POOL, CURB.width)) return { y: CURB.height, onto: 'stone' };
  if (BEDS.some((bed) => inside(bed, 0))) return { y: soilHeight(x, z), onto: 'soil' };
  if (BEDS.some((bed) => inside(bed, 0.25))) return { y: BED.rim, onto: 'stone' };
  const rise = floorRise(x, z);
  return rise < -0.012 ? { y: 0, onto: 'water' } : { y: Math.max(0, rise), onto: 'stone' };
}

/** 위에서 본 칸마다 가장 처진 잎 끝을 고르고, 그 가운데 군데군데만 남긴다 */
export function chooseDrips(tips: readonly LeafTip[]): LeafDrip[] {
  const lowest = new Map<string, LeafTip>();
  for (const tip of tips) {
    const [x, y, z] = tip;
    if (y < 0.9 || x < WALL.minX + 0.04 || x > WALL.maxX - 0.04 || z < WALL.minZ + 0.04 || z > WALL.maxZ - 0.04) continue;
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    const kept = lowest.get(key);
    if (!kept || y < kept[1]) lowest.set(key, tip);
  }
  const drips: LeafDrip[] = [];
  let rippling = 0;
  // 물결을 낼 자리가 한 나무에 몰리지 않게 차례를 섞는다
  for (const at of [...lowest.values()].sort((a, b) => pick(...a) - pick(...b))) {
    const [x, y, z] = at;
    // 물이 모여 내려오는 가지가 따로 있어, 한 무리는 잦고 그 옆은 마른다
    const gather = noise(x * 1.5 + 30, y * 0.8 + 30, z * 1.5 + 30);
    if (gather + 0.3 * pick(x, y, z) < 0.6) continue;
    const ground = under(x, z);
    const ripple = ground.onto === 'water' && rippling < MOST_RIPPLING;
    if (ripple) rippling++;
    drips.push({
      at,
      fall: Math.sqrt((2 * (y - ground.y)) / 9.8),
      rate: ripple ? RIPPLE_RATE : 0.3 + 0.4 * pick(z, x, y),
      phase: pick(y, z, x),
      rank: ripple ? 0 : pick(x + 3, z + 5, y + 7),
      onto: ground.onto === 'water' && !ripple ? 'soil' : ground.onto,
    });
  }
  return drips;
}

let built: readonly LeafDrip[] | undefined;
/** 안뜰의 나무와 담쟁이에서 떨어지는 물방울 */
export const leafDrips = (): readonly LeafDrip[] => (built ??= chooseDrips(pondPlants().tips));

/** 튀는 방울: 물방울 하나에 이만큼 */
const SPRAY = 3;

/**
 * 물방울마다 네모 여럿: 맺힌 방울, 떨어지는 방울, 튀는 방울. 움직임은 모두 셰이더가 시계로 정한다.
 * `normal` (떨어지는 시간, 네모의 쓰임(-2 맺힌 것, -1 떨어지는 것, 0~ 튀는 것), 1초에 떨어지는 수), `uv` 네모 안의 자리 -1~1, `color` (박자, 보이는 차례)
 */
export function leafDripGeometry(drips: readonly LeafDrip[] = leafDrips()): Geometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  for (const d of drips) {
    for (let kind = -2; kind < (d.onto === 'soil' ? 0 : SPRAY); kind++) {
      const base = position.length / 3;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        position.push(...d.at);
        normal.push(d.fall, kind, d.rate);
        uv.push(u, v);
        color.push(d.phase, d.rank, 0);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  return new Geometry('leaf drips')
    .setAttribute('position', new Float32Array(position), 3)
    .setAttribute('normal', new Float32Array(normal), 3)
    .setAttribute('uv', new Float32Array(uv), 2)
    .setAttribute('color', new Float32Array(color), 3)
    .setIndex(new Uint32Array(index));
}
