import { Geometry } from '../../../lib/geometry';
import { pick } from './heap';
import { LAMP, WALL } from './layout';
import { houseEaves } from './outland';

/** 처마 끝에서 떨어지는 낙숫물의 자리와 띠 (docs/content/ripplePond.md "낙숫물"). GPU와 DOM에 의존하지 않는다 */
export interface Spout {
  /** 물이 처마를 떠나는 자리 */
  readonly at: readonly [number, number, number];
  /** 처마 밖으로 밀려나는 빠르기 (m/s) */
  readonly out: readonly [number, number];
  /** 떨어지는 시간 (초) */
  readonly fall: number;
  /** 물의 양 0~1: 많으면 실처럼 이어지고 적으면 방울로만 떨어진다 */
  readonly flow: number;
  /** 제 박자 0~1 */
  readonly phase: number;
}

const GRAVITY = 9.8;
/** 물결을 일으키는 큰 방울: 낙숫물 하나가 1초에 떨어뜨리는 수 */
export const DRIP_RATE = 0.5;

const spout = (x: number, y: number, z: number, out: readonly [number, number], ground: number, flow: number): Spout => ({
  at: [x, y, z],
  out,
  fall: Math.sqrt((2 * (y - ground)) / GRAVITY),
  flow,
  phase: pick(x, y, z),
});

/** 안뜰 안의 낙숫물: 대문 기왓골 열다섯과 석등 지붕의 여섯 귀 */
export const YARD_SPOUTS: readonly Spout[] = [
  ...Array.from({ length: 15 }, (_, i) => {
    const x = -1.54 + i * 0.22;
    return spout(x, 2.945, WALL.maxZ - 0.87, [0.06 * (pick(i, 1, 2) - 0.5), -0.16 - 0.1 * pick(i, 3, 4)], 0, 0.35 + 0.65 * pick(i, 5, 6));
  }),
  ...Array.from({ length: 6 }, (_, i) => {
    const a = ((i + 0.5) * Math.PI) / 3;
    return spout(LAMP[0] + Math.cos(a) * 0.485, 1.165, LAMP[2] + Math.sin(a) * 0.485, [Math.cos(a) * 0.05, Math.sin(a) * 0.05], 0, 0.12 * pick(i, 7, 8));
  }),
];

/** 물이 바닥에 닿는 자리 */
export const landing = (s: Spout): [number, number] => [s.at[0] + s.out[0] * s.fall, s.at[2] + s.out[1] * s.fall];

/** 튀는 물방울: 낙숫물 하나에 이만큼 */
const SPRAY = 6;
const STEPS = 10;

/**
 * 낙숫물의 띠와 튀는 방울. 움직임은 모두 셰이더가 시계로 정한다.
 * `position` 처마 자리, `normal` (밀려나는 x, 튀는 방울의 번호(띠는 -1), 밀려나는 z), `uv` (가로 -1~1, 떨어진 시간의 몫 0~1), `color` (떨어지는 시간, 물의 양, 박자, 담 너머)
 */
export function dripGeometry(): Geometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const point = (s: Spout, kind: number, u: number, v: number, far: number): void => {
    position.push(...s.at);
    normal.push(s.out[0], kind, s.out[1]);
    uv.push(u, v);
    color.push(s.fall, s.flow, s.phase, far);
  };
  const ribbon = (s: Spout, kind: number, steps: number, far: number): void => {
    const base = position.length / 3;
    for (let i = 0; i <= steps; i++) for (const u of [-1, 1]) point(s, kind, u, i / steps, far);
    for (let i = 0; i < steps; i++) index.push(base + i * 2, base + i * 2 + 1, base + i * 2 + 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2);
  };
  for (const s of YARD_SPOUTS) {
    ribbon(s, -1, STEPS, 0);
    for (let i = 0; i < SPRAY; i++) ribbon(s, i, 1, 0);
  }
  // 이웃집의 처마는 담 위로 보이는 만큼만 떨어진다
  for (const e of houseEaves()) ribbon(spout(...e.at, [e.out[0] * 0.2, e.out[1] * 0.2], WALL.height - 1, 0.3 + 0.7 * pick(...e.at)), -1, 4, 1);
  return new Geometry('eave drips')
    .setAttribute('position', new Float32Array(position), 3)
    .setAttribute('normal', new Float32Array(normal), 3)
    .setAttribute('uv', new Float32Array(uv), 2)
    .setAttribute('color', new Float32Array(color), 4)
    .setIndex(new Uint32Array(index));
}
