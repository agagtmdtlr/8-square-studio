import { Geometry } from '../../../lib/geometry';
import { noise, pick, ramp } from './heap';
import { KIND } from './kinds';
import { CURB, POOL } from './layout';
import { floorRise } from './pavement';

/** 돌에 앉은 이끼 (docs/content/ripplePond.md "돌의 크랙과 이끼"): 어디에 얼마나 앉는가와, 그 위에 돋은 잔 잎. GPU와 DOM에 의존하지 않는다 */

/** 재질 칸에 더해 적는 이끼의 몫의 크기. 칸은 반올림으로 읽으므로 0.5보다 작다 */
export const MOSS_SHARE = 0.45;
/** 덩이를 쌓을 때(`masonry.ts` `block`) 이음매 곁에 적어 두는 표시의 크기 */
export const SEAM_HINT = 0.3;

/** 그 자리에 이끼가 앉은 몫 0~1. `seam`은 이음매와 밑동에 가까운 정도 */
export function mossAt(x: number, y: number, z: number, ny: number, nz: number, seam: number): number {
  const field = 0.5 * noise(x * 1.1 + 20, y * 1.1 + 20, z * 1.1 + 20) + 0.32 * noise(x * 3.7 + 20, y * 3.7 + 20, z * 3.7 + 20) + 0.18 * noise(x * 11 + 20, y * 11 + 20, z * 11 + 20);
  // 물이 모이는 이음매와 밑동, 그늘지는 뒷면에 잘 앉고, 밟히는 윗면 가운데는 성기다
  const wet = 0.15 * seam + 0.07 * ramp(0.2, 0.02, y) + 0.05 * ramp(0.2, -0.5, nz) - 0.05 * ramp(0.6, 0.95, ny);
  return ramp(0.5, 0.72, field + wet);
}

/** 돌의 그물에 이끼의 몫을 적는다 */
export function growMoss(stone: Geometry): Geometry {
  const p = stone.attribute('position').array;
  const n = stone.attribute('normal').array;
  const c = stone.attribute('color').array as Float32Array;
  for (let i = 0; i < p.length / 3; i++) {
    const w = c[i * 4 + 3];
    if (Math.round(w) !== KIND.stone) continue;
    // 쇠 장식에는 앉지 않는다
    const iron = c[i * 4] + c[i * 4 + 1] + c[i * 4 + 2] < 0.2;
    c[i * 4 + 3] = KIND.stone + (iron ? 0 : MOSS_SHARE * mossAt(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], n[i * 3 + 1], n[i * 3 + 2], Math.max(0, w - KIND.stone) / SEAM_HINT));
  }
  return stone;
}

/** 이끼가 짙은 돌 위의 잔 잎과, 돌 밑동의 웅덩이에서 돋은 풀. 잎마다 삼각형 하나. 색의 A는 밑동 0에서 끝 1 */
export function mossTufts(stone: Geometry, most = 52000): Geometry {
  const p = stone.attribute('position').array;
  const n = stone.attribute('normal').array;
  const c = stone.attribute('color').array;
  const index = stone.index as ArrayLike<number>;
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  let seed = 0;
  const random = () => pick(++seed * 0.41, 13.7, 2.9);
  const blade = (at: readonly number[], up: readonly number[], long: number, wide: number, spread: number, tint: readonly number[]) => {
    const a = random() * 6.283;
    const o = [Math.cos(a) * spread, 0.2 * spread, Math.sin(a) * spread];
    const d = [up[0] + o[0], up[1] + o[1], up[2] + o[2]];
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    const s = [d[1] * up[2] - d[2] * up[1] + 1e-4, d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]];
    const m = Math.hypot(s[0], s[1], s[2]) || 1;
    for (const [side, t] of [[-1, 0], [1, 0], [0, 1]]) {
      for (let k = 0; k < 3; k++) {
        position.push(at[k] + (d[k] / l) * long * t + (s[k] / m) * wide * side);
        normal.push(up[k] * 0.75 + (d[k] / l) * 0.25);
      }
      color.push(tint[0], tint[1], tint[2], t);
    }
  };
  /** 삼각형의 넓이만큼 뿌릴 몫을 쌓아 두고 넘칠 때마다 한 다발 */
  let owed = 0;
  const DENSITY = 3600;
  for (let f = 0; f < index.length && position.length / 9 < most * 5; f += 3) {
    const t = [index[f], index[f + 1], index[f + 2]];
    if (Math.round(c[t[0] * 4 + 3]) !== KIND.stone) continue;
    const moss = t.map((i) => (c[i * 4 + 3] - KIND.stone) / MOSS_SHARE);
    const thick = (moss[0] + moss[1] + moss[2]) / 3;
    // 카메라가 다가갈 수 있는 낮은 돌만
    if (thick < 0.5 || p[t[0] * 3 + 1] > 1.7 || p[t[0] * 3 + 1] < -0.005) continue;
    const e = [0, 1, 2].map((k) => p[t[1] * 3 + k] - p[t[0] * 3 + k]);
    const g = [0, 1, 2].map((k) => p[t[2] * 3 + k] - p[t[0] * 3 + k]);
    owed += 0.5 * Math.hypot(e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]) * DENSITY * ramp(0.5, 1, thick);
    while (owed > 1) {
      owed--;
      let [u, v] = [random(), random()];
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      const up = [0, 1, 2].map((k) => n[t[0] * 3 + k]);
      const fresh = 0.55 + 0.75 * random();
      const gold = random() < 0.2 ? 1.5 : 1;
      for (let k = 0; k < 5; k++) {
        const at = [0, 1, 2].map((q) => p[t[0] * 3 + q] + e[q] * u + g[q] * v + (random() - 0.5) * 0.012 - up[q] * 0.001);
        blade(at, up, 0.006 + 0.011 * random() * thick, 0.0011 + 0.0008 * random(), 1.1, [0.13 * fresh * gold, 0.205 * fresh, 0.03 * fresh]);
      }
    }
  }
  // 못 둘레의 얕은 웅덩이에서 돋은 풀: 테두리 돌의 바깥 밑동을 따라
  const out = CURB.width + 0.03;
  for (let k = 0; k < 1500; k++) {
    const side = Math.floor(random() * 4);
    const s = random();
    const gap = out + 0.5 * random() ** 3;
    const x = side < 2 ? POOL.minX - out + s * (POOL.maxX - POOL.minX + out * 2) : side === 2 ? POOL.minX - gap : POOL.maxX + gap;
    const z = side < 2 ? (side ? POOL.maxZ + gap : POOL.minZ - gap) : POOL.minZ + s * (POOL.maxZ - POOL.minZ);
    const rise = floorRise(x, z);
    if (rise > -0.004 || noise(x * 1.9 + 8, z * 1.9 + 8, 4) < 0.56) continue;
    const fresh = 0.6 + 0.7 * random();
    for (let j = 0; j < 7; j++) blade([x + (random() - 0.5) * 0.03, Math.max(rise, -0.03), z + (random() - 0.5) * 0.03], [0, 1, 0], 0.035 + 0.06 * random(), 0.0016, 0.5, [0.06 * fresh, 0.15 * fresh, 0.03 * fresh]);
  }
  const geometry = new Geometry('moss tufts').setAttribute('position', new Float32Array(position), 3).setAttribute('normal', new Float32Array(normal), 3).setAttribute('color', new Float32Array(color), 4);
  geometry.setIndex(Array.from({ length: position.length / 3 }, (_, i) => i));
  return geometry;
}
