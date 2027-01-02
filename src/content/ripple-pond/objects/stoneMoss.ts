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

/** 방석 한 덩이의 크기(m)와 가장 두꺼운 데의 두께(m) */
const CUSHION = 0.085;
const THICK = 0.042;

/** 세 정수에 번호 하나를 매어 두는 표. 모서리가 수십만 개라 `Map`보다 몇 배 빠른 자리 찾기 표로 둔다 */
class Table {
  private readonly keys: Int32Array;
  private readonly values: Int32Array;
  private readonly mask: number;
  constructor(most: number) {
    const size = 2 ** Math.ceil(Math.log2(most * 2 + 16));
    this.keys = new Int32Array(size * 3);
    this.values = new Int32Array(size).fill(-2);
    this.mask = size - 1;
  }
  /** 적어 둔 번호. 처음 보는 열쇠면 `make`의 값을 적는다 */
  get(a: number, b: number, c: number, make: () => number): number {
    const { keys, values, mask } = this;
    let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177);
    h = (h ^ (h >>> 15)) & mask;
    while (values[h] !== -2) {
      if (keys[h * 3] === a && keys[h * 3 + 1] === b && keys[h * 3 + 2] === c) return values[h];
      h = (h + 1) & mask;
    }
    keys[h * 3] = a;
    keys[h * 3 + 1] = b;
    keys[h * 3 + 2] = c;
    return (values[h] = make());
  }
}

/** 둥근 덩이들이 서로 밀고 앉은 무늬: 덩이 가운데 1, 덩이 사이 골 0 */
function domes(x: number, y: number, z: number, size: number): number {
  const [qx, qy, qz] = [x / size, y / size, z / size];
  const [hx, hy, hz] = [Math.floor(qx - 0.5), Math.floor(qy - 0.5), Math.floor(qz - 0.5)];
  let near = 9;
  for (let k = 0; k < 8; k++) {
    const i = hx + (k & 1);
    const j = hy + ((k >> 1) & 1);
    const l = hz + (k >> 2);
    const dx = i + 0.2 + 0.6 * pick(i, j, l) - qx;
    const dy = j + 0.2 + 0.6 * pick(j, l, i + 50) - qy;
    const dz = l + 0.2 + 0.6 * pick(l, i, j + 90) - qz;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < near) near = d;
  }
  return Math.sqrt(Math.max(0, 1 - Math.min(1, near / (0.72 * 0.72))));
}

/**
 * 돌 위에 도톰하게 부푼 이끼: 이끼가 앉은 면을 떼어 잘게 나누고 두께만큼 밀어 올린 실제 모형이다.
 * 몫이 옅은 가장자리는 돌 밑으로 꺼져 돌의 겉에 그린 이끼(`pond.solid`)로 이어진다. 색의 A는 덩이의 높이 (골 0, 마루 1)
 */
export function mossCushions(stone: Geometry, edge = 0.033): Geometry {
  const p = stone.attribute('position').array;
  const n = stone.attribute('normal').array;
  const c = stone.attribute('color').array;
  const source = stone.index as ArrayLike<number>;
  const at: number[] = [];
  const up: number[] = [];
  const share: number[] = [];
  // 모서리에서 갈라진 꼭짓점을 하나로 모아, 밀어 올려도 벌어지지 않게 한다
  const welded = new Table(p.length / 3);
  const weld = (i: number): number => {
    const k = welded.get(Math.round(p[i * 3] * 2000), Math.round(p[i * 3 + 1] * 2000), Math.round(p[i * 3 + 2] * 2000), () => {
      at.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      up.push(0, 0, 0);
      share.push((c[i * 4 + 3] - KIND.stone) / MOSS_SHARE);
      return share.length - 1;
    });
    for (let m = 0; m < 3; m++) up[k * 3 + m] += n[i * 3 + m];
    return k;
  };
  let faces: number[] = [];
  for (let f = 0; f < source.length; f += 3) {
    const t = [source[f], source[f + 1], source[f + 2]];
    if (Math.round(c[t[0] * 4 + 3]) !== KIND.stone) continue;
    // 카메라가 다가갈 수 있는 낮은 돌만
    if (p[t[0] * 3 + 1] > 1.7 || p[t[0] * 3 + 1] < -0.03) continue;
    if (Math.max(c[t[0] * 4 + 3], c[t[1] * 4 + 3], c[t[2] * 4 + 3]) - KIND.stone < 0.4 * MOSS_SHARE) continue;
    const w = [weld(t[0]), weld(t[1]), weld(t[2])];
    if (w[0] !== w[1] && w[1] !== w[2] && w[0] !== w[2]) faces.push(...w);
  }
  // 긴 모서리만 반으로 나눈다. 나눌지는 모서리 혼자 정하므로 이웃한 면과 어긋나지 않는다
  for (let pass = 0; pass < 4; pass++) {
    const middle = new Table(faces.length);
    const half = (a: number, b: number): number => middle.get(Math.min(a, b), Math.max(a, b), 0, () => {
      const [dx, dy, dz] = [at[a * 3] - at[b * 3], at[a * 3 + 1] - at[b * 3 + 1], at[a * 3 + 2] - at[b * 3 + 2]];
      if (dx * dx + dy * dy + dz * dz <= edge * edge) return -1;
      const la = Math.sqrt(up[a * 3] ** 2 + up[a * 3 + 1] ** 2 + up[a * 3 + 2] ** 2) || 1;
      const lb = Math.sqrt(up[b * 3] ** 2 + up[b * 3 + 1] ** 2 + up[b * 3 + 2] ** 2) || 1;
      for (let m = 0; m < 3; m++) {
        at.push((at[a * 3 + m] + at[b * 3 + m]) / 2);
        up.push(up[a * 3 + m] / la + up[b * 3 + m] / lb);
      }
      share.push((share[a] + share[b]) / 2);
      return share.length - 1;
    });
    const next: number[] = [];
    for (let f = 0; f < faces.length; f += 3) {
      let [a, b, d] = [faces[f], faces[f + 1], faces[f + 2]];
      let [x, y, z] = [half(a, b), half(b, d), half(d, a)];
      const cuts = +(x >= 0) + +(y >= 0) + +(z >= 0);
      if (cuts === 0) next.push(a, b, d);
      else if (cuts === 3) next.push(a, x, z, x, b, y, z, y, d, x, y, z);
      else {
        // 하나만 나누면 첫 모서리로, 둘을 나누면 남은 모서리가 마지막에 오게 돌린다
        while (cuts === 1 ? x < 0 : z >= 0) [a, b, d, x, y, z] = [b, d, a, y, z, x];
        if (cuts === 1) next.push(a, x, d, x, b, d);
        else next.push(a, x, d, x, y, d, x, b, y);
      }
    }
    if (next.length === faces.length) break;
    faces = next;
  }
  const count = share.length;
  const position = new Float32Array(count * 3);
  const crest = new Float32Array(count);
  const rise = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]];
    const l = Math.hypot(up[i * 3], up[i * 3 + 1], up[i * 3 + 2]) || 1;
    const ragged = share[i] + 0.5 * (noise(x * 14 + 30, y * 14 + 30, z * 14 + 30) - 0.5);
    const body = ramp(0.42, 0.95, ragged);
    const dome = body <= 0 ? 0 : domes(x, y, z, CUSHION);
    crest[i] = dome;
    // 큰 덩이마다 두께가 달라 낮은 깔개와 봉긋한 방석이 섞인다
    const own = body <= 0 ? 0 : 0.3 + 0.95 * noise(x * 5 + 60, y * 5 + 60, z * 5 + 60);
    rise[i] = body <= 0 ? -0.006 : -0.003 + THICK * body * own * (0.16 + 0.9 * dome);
    for (let m = 0; m < 3; m++) position[i * 3 + m] = at[i * 3 + m] + (up[i * 3 + m] / l) * rise[i];
  }
  const index: number[] = [];
  const normal = new Float32Array(count * 3);
  for (let f = 0; f < faces.length; f += 3) {
    const [a, b, d] = [faces[f], faces[f + 1], faces[f + 2]];
    if (rise[a] <= 0 && rise[b] <= 0 && rise[d] <= 0) continue;
    const [ax, ay, az] = [position[a * 3], position[a * 3 + 1], position[a * 3 + 2]];
    const [ex, ey, ez] = [position[b * 3] - ax, position[b * 3 + 1] - ay, position[b * 3 + 2] - az];
    const [gx, gy, gz] = [position[d * 3] - ax, position[d * 3 + 1] - ay, position[d * 3 + 2] - az];
    const q = [ey * gz - ez * gy, ez * gx - ex * gz, ex * gy - ey * gx];
    // 감긴 쪽이 섞여 있어 돌의 노멀을 따른다
    const side = Math.sign(q[0] * up[a * 3] + q[1] * up[a * 3 + 1] + q[2] * up[a * 3 + 2]) || 1;
    for (let m = 0; m < 3; m++) {
      normal[a * 3 + m] += q[m] * side;
      normal[b * 3 + m] += q[m] * side;
      normal[d * 3 + m] += q[m] * side;
    }
    index.push(a, b, d);
  }
  // 쓰는 꼭짓점만 남긴다
  const place = new Int32Array(count).fill(-1);
  const out = { position: [] as number[], normal: [] as number[], color: [] as number[] };
  const packed = index.map((i) => {
    if (place[i] < 0) {
      place[i] = out.position.length / 3;
      const l = Math.hypot(normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]) || 1;
      for (let m = 0; m < 3; m++) {
        out.position.push(position[i * 3 + m]);
        out.normal.push(normal[i * 3 + m] / l);
      }
      out.color.push(Math.max(0, rise[i]) / THICK, 0, 0, crest[i]);
    }
    return place[i];
  });
  const geometry = new Geometry('moss cushions').setAttribute('position', new Float32Array(out.position), 3).setAttribute('normal', new Float32Array(out.normal), 3).setAttribute('color', new Float32Array(out.color), 4);
  geometry.setIndex(packed);
  return geometry;
}

/** 이끼 방석(`mossCushions`) 위의 잔 잎과, 돌 밑동의 웅덩이에서 돋은 풀. 잎마다 삼각형 하나. 색의 A는 밑동 0에서 끝 1 */
export function mossTufts(cushions: Geometry, most = 70000): Geometry {
  const p = cushions.attribute('position').array;
  const n = cushions.attribute('normal').array;
  const c = cushions.attribute('color').array;
  const index = cushions.index as ArrayLike<number>;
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
  const area = (a: number, b: number, d: number): number => {
    const [ax, ay, az] = [p[a * 3], p[a * 3 + 1], p[a * 3 + 2]];
    const [ex, ey, ez] = [p[b * 3] - ax, p[b * 3 + 1] - ay, p[b * 3 + 2] - az];
    const [gx, gy, gz] = [p[d * 3] - ax, p[d * 3 + 1] - ay, p[d * 3 + 2] - az];
    return 0.5 * Math.sqrt((ey * gz - ez * gy) ** 2 + (ez * gx - ex * gz) ** 2 + (ex * gy - ey * gx) ** 2);
  };
  // 카메라는 못 위만 다니므로 못을 마주한 돌에만 심는다
  const seen = (i: number) => p[i * 3] > POOL.minX - 1.6 && p[i * 3] < POOL.maxX + 1.6 && p[i * 3 + 2] > POOL.minZ - 1.7 && p[i * 3 + 2] < POOL.maxZ + 1.6;
  let whole = 0;
  for (let f = 0; f < index.length; f += 3) if (seen(index[f])) whole += area(index[f], index[f + 1], index[f + 2]);
  /** 삼각형의 넓이만큼 뿌릴 몫을 쌓아 두고 넘칠 때마다 한 다발. 이끼가 넓으면 성기게 뿌려 구석까지 돋는다 */
  let owed = 0;
  const density = Math.min(6000, (most * 1.5) / whole);
  for (let f = 0; f < index.length; f += 3) {
    const t = [index[f], index[f + 1], index[f + 2]];
    const thick = Math.min(1, (c[t[0] * 4] + c[t[1] * 4] + c[t[2] * 4]) / 1.5);
    if (!seen(t[0]) || thick < 0.1 || p[t[0] * 3 + 1] < -0.005) continue;
    owed += area(t[0], t[1], t[2]) * density * (0.35 + 0.65 * thick);
    if (owed <= 1) continue;
    const e = [0, 1, 2].map((k) => p[t[1] * 3 + k] - p[t[0] * 3 + k]);
    const g = [0, 1, 2].map((k) => p[t[2] * 3 + k] - p[t[0] * 3 + k]);
    while (owed > 1) {
      owed--;
      let [u, v] = [random(), random()];
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      const up = [0, 1, 2].map((k) => n[t[0] * 3 + k]);
      const fresh = 0.55 + 0.75 * random();
      const gold = random() < 0.2 ? 1.5 : 1;
      for (let k = 0; k < 5; k++) {
        const at = [0, 1, 2].map((q) => p[t[0] * 3 + q] + e[q] * u + g[q] * v + (random() - 0.5) * 0.012 - up[q] * 0.001);
        blade(at, up, 0.008 + 0.012 * random(), 0.0015 + 0.001 * random(), 1.3, [0.12 * fresh * gold, 0.2 * fresh, 0.032 * fresh]);
      }
      // 군데군데 홀씨주머니를 단 가는 줄기가 선다
      if (random() < 0.035 * thick) for (let k = 0; k < 4; k++) blade([0, 1, 2].map((q) => p[t[0] * 3 + q] + (random() - 0.5) * 0.02), up, 0.018 + 0.016 * random(), 0.0008, 0.35, [0.24 * fresh, 0.13 * fresh, 0.035 * fresh]);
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
