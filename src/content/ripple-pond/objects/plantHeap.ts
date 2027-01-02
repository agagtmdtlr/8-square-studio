import type { V3 } from './heap';
import { CURB, POOL } from './layout';

/** 물풀의 모형을 짓는 밑감 (`waterPlants.ts`, `marsh.ts`). GPU와 DOM에 의존하지 않는다 */
/** 꼭짓점 `uv.y`에 적는 갈래 */
export const PLANT_KIND = { leaf: 0, rock: 1, tuft: 2, pad: 3 } as const;

/** 물 밑 이만큼까지만 자란다 (m) */
export const SKIN = 0.025;
export const unit = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** 물풀의 꼭짓점 더미. 포기마다 인덱스를 따로 모은다 */
export class PlantHeap {
  /** 물 위로 나와도 되는가. 아니면 물 밑에 눌러 둔다 */
  constructor(private readonly above = false) {}

  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly uv: number[] = [];
  /** 포기마다의 인덱스 */
  readonly parts: number[][] = [];
  private part: number[] = [];

  next(): void {
    this.part = [];
    this.parts.push(this.part);
  }
  vertex(p: V3, n: V3, tint: V3, sway: number, across: number, kind: number, along: number): number {
    // 테두리 돌보다 높이 자란 것만 못 밖으로 기운다
    const free = this.above && p[1] > CURB.height + 0.02;
    this.position.push(free ? p[0] : Math.min(POOL.maxX, Math.max(POOL.minX, p[0])), this.above ? p[1] : Math.min(p[1], -SKIN), free ? p[2] : Math.min(POOL.maxZ, Math.max(POOL.minZ, p[2])));
    this.normal.push(...n);
    this.color.push(tint[0], tint[1], tint[2], sway);
    this.uv.push(across, kind * 2 + Math.min(0.999, along));
    return this.position.length / 3 - 1;
  }
  triangle(...i: number[]): void {
    this.part.push(...i);
  }

  /** 길을 따라 폭이 변하는 잎 한 장. `path(t)`는 가운데 줄, `width(t)`는 반폭, `cup`은 가장자리가 들린 몫 */
  leaf(path: (t: number) => V3, width: (t: number) => number, side: V3, rows: number, tint: V3, rootSway: number, cup = 0.25, wave = 0): void {
    let before: number[] = [];
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const at = path(t);
      const e = 0.02;
      const [a, b] = [path(Math.max(0, t - e)), path(Math.min(1, t + e))];
      const along = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const s = side;
      const n = unit([along[1] * s[2] - along[2] * s[1], along[2] * s[0] - along[0] * s[2], along[0] * s[1] - along[1] * s[0]]);
      const w = width(t);
      const row = [-1, 0, 1].map((u) => {
        const lift = w * (cup * Math.abs(u) + wave * u * Math.sin(t * 19 + u));
        const tilt = unit([n[0] - s[0] * u * cup * 1.6, n[1] - s[1] * u * cup * 1.6, n[2] - s[2] * u * cup * 1.6]);
        return this.vertex([at[0] + s[0] * w * u + n[0] * lift, at[1] + s[1] * w * u + n[1] * lift, at[2] + s[2] * w * u + n[2] * lift], tilt, tint, rootSway + (1 - rootSway) * t, u, PLANT_KIND.leaf, t);
      });
      if (before.length) for (const k of [0, 1]) this.triangle(before[k], before[k + 1], row[k], before[k + 1], row[k + 1], row[k]);
      before = row;
    }
  }
}
