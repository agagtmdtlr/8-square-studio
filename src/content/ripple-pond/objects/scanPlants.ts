import { Geometry } from '../../../lib/geometry';
import type { V3 } from './heap';

/**
 * 스캔한 식물 (Poly Haven, CC0)을 화단에 심는 일. 모형은 `courtyard/plants` 한 파일에 종마다 여러 그루가 들어 있고
 * (이름 `<종 번호>-<원래 이름>`), 그림은 여섯 칸짜리 한 장이다 (docs/content/ripplePond.md "재질"). GPU와 DOM에 의존하지 않는다.
 */

/** 종: 그림의 칸 번호(모형 이름 앞의 수)이자 아래 표의 자리 */
export const SPECIES = { anthurium: 0, calathea: 1, fern: 2, dock: 3, nettle: 4, sorrel: 5 } as const;
export type Species = (typeof SPECIES)[keyof typeof SPECIES];

/** 모형의 크기에 곱하는 수 [작게, 크게]. 어린 포기를 스캔한 것은 다 자란 크기로 키운다 */
export const SPECIES_SCALE: Readonly<Record<Species, readonly [number, number]>> = { 0: [1.2, 1.9], 1: [1.3, 2], 2: [0.9, 1.4], 3: [2.4, 3.6], 4: [3.4, 5], 5: [2, 3.2] };

/** 심을 자리 하나 */
export interface ScanSpot {
  readonly species: Species;
  readonly at: V3;
  readonly scale: number;
  readonly yaw: number;
  /** 어느 그루를 쓸지 (0~1) */
  readonly pick: number;
  /** 잎 색의 밝기 */
  readonly fresh: number;
}

/** 읽어 온 그루 하나 */
export interface ScanModel {
  readonly species: number;
  readonly position: ArrayLike<number>;
  readonly normal: ArrayLike<number>;
  readonly uv: ArrayLike<number>;
  readonly index: ArrayLike<number>;
}

/** 그림 한 칸이 실제로 몇 m인가: 면의 넓이를 그림에서 차지한 넓이로 나눈 것의 제곱근 */
function metresPerCell(model: ScanModel): number {
  const { position: p, uv, index } = model;
  let area = 0;
  let painted = 0;
  for (let f = 0; f < index.length; f += 3) {
    const [a, b, c] = [index[f], index[f + 1], index[f + 2]];
    const u = [0, 1, 2].map((k) => p[b * 3 + k] - p[a * 3 + k]);
    const v = [0, 1, 2].map((k) => p[c * 3 + k] - p[a * 3 + k]);
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    painted += Math.abs((uv[b * 2] - uv[a * 2]) * (uv[c * 2 + 1] - uv[a * 2 + 1]) - (uv[c * 2] - uv[a * 2]) * (uv[b * 2 + 1] - uv[a * 2 + 1])) * 6;
  }
  return Math.sqrt(area / Math.max(painted, 1e-9));
}

/**
 * 자리마다 그루를 골라 한 지오메트리로 굳힌다.
 * 꼭짓점 색은 빛깔이 아니라 재질이 읽는 값이다: R 밝기, G 흔들리는 몫(위로 갈수록), B 그림 한 칸의 크기(m), A 포기 안에서 하늘이 보이는 몫.
 */
export function plantScans(models: readonly ScanModel[], spots: readonly ScanSpot[]): Geometry {
  const kinds = models.map((model) => {
    let top = 0;
    let wide = 0;
    for (let i = 0; i < model.position.length; i += 3) {
      top = Math.max(top, model.position[i + 1]);
      wide = Math.max(wide, Math.hypot(model.position[i], model.position[i + 2]));
    }
    return { model, top, wide, metres: metresPerCell(model) };
  });
  const planted = spots.flatMap((spot) => {
    const same = kinds.filter((k) => k.model.species === spot.species);
    return same.length ? [{ spot, kind: same[Math.min(same.length - 1, Math.floor(spot.pick * same.length))] }] : [];
  });
  const vertices = planted.reduce((n, { kind }) => n + kind.model.position.length / 3, 0);
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const uv = new Float32Array(vertices * 2);
  const color = new Float32Array(vertices * 4);
  const index = new Uint32Array(planted.reduce((n, { kind }) => n + kind.model.index.length, 0));
  let v = 0;
  let f = 0;
  for (const { spot, kind } of planted) {
    const { model, top, wide, metres } = kind;
    const cos = Math.cos(spot.yaw);
    const sin = Math.sin(spot.yaw);
    const { position: p, normal: n } = model;
    for (let i = 0; i < model.index.length; i++) index[f++] = model.index[i] + v;
    for (let i = 0; i < p.length / 3; i++, v++) {
      const [x, y, z] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
      position[v * 3] = spot.at[0] + (x * cos + z * sin) * spot.scale;
      position[v * 3 + 1] = spot.at[1] + y * spot.scale;
      position[v * 3 + 2] = spot.at[2] + (z * cos - x * sin) * spot.scale;
      normal[v * 3] = n[i * 3] * cos + n[i * 3 + 2] * sin;
      normal[v * 3 + 1] = n[i * 3 + 1];
      normal[v * 3 + 2] = n[i * 3 + 2] * cos - n[i * 3] * sin;
      uv[v * 2] = model.uv[i * 2];
      // glTF는 그림의 위가 0이고 엔진의 그림은 아래가 0이다
      uv[v * 2 + 1] = 1 - model.uv[i * 2 + 1];
      const out = Math.max(Math.max(0, y) / top, (Math.hypot(x, z) / wide) * 0.9);
      color.set([spot.fresh, Math.max(0, y) / top, metres * spot.scale, 0.35 + 0.65 * Math.min(1, out * 1.15)], v * 4);
    }
  }
  const geometry = new Geometry('scanned plants').setAttribute('position', position, 3).setAttribute('normal', normal, 3).setAttribute('uv', uv, 2).setAttribute('color', color, 4);
  geometry.index = index;
  return geometry;
}
