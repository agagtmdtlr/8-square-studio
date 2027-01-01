import { Geometry } from '../../../lib/geometry';

/** 안뜰의 모형을 짓는 밑감: 잡음, 꼭짓점 더미, 휜 관과 돌려 깎은 모양. GPU와 DOM에 의존하지 않는다 */

export type V3 = [number, number, number];

/** 정수 자리마다 정해진 0~1의 수. 꼭짓점마다 수십 번 불러 삼각함수를 쓰지 않는다 */
const lattice = (i: number, j: number, k: number): number => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h = Math.imul(h ^ (h >>> 15), 668265263);
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
};
/** 자리마다 정해진 0~1의 수 (소수 셋째 자리까지 가린다) */
export const pick = (x: number, y: number, z: number): number => lattice(Math.round(x * 1000), Math.round(y * 1000), Math.round(z * 1000));

/** 0~1의 부드러운 잡음 */
export function noise(x: number, y: number, z = 0): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  let u = x - i;
  let v = y - j;
  let w = z - k;
  u *= u * (3 - 2 * u);
  v *= v * (3 - 2 * v);
  const a0 = lattice(i, j, k);
  const b0 = lattice(i, j + 1, k);
  const near = a0 + (lattice(i + 1, j, k) - a0) * u;
  const near2 = b0 + (lattice(i + 1, j + 1, k) - b0) * u;
  const front = near + (near2 - near) * v;
  if (w === 0) return front;
  w *= w * (3 - 2 * w);
  const a1 = lattice(i, j, k + 1);
  const b1 = lattice(i, j + 1, k + 1);
  const far = a1 + (lattice(i + 1, j, k + 1) - a1) * u;
  const far2 = b1 + (lattice(i + 1, j + 1, k + 1) - b1) * u;
  return front + (far + (far2 - far) * v - front) * w;
}

export const ramp = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 꼭짓점을 쌓는 곳. 법선은 대강의 쪽만 적어 두고 `smooth`가 면에서 다시 구한다 */
export class Heap {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly index: number[] = [];

  get count(): number {
    return this.position.length / 3;
  }
  point(p: readonly number[], n: readonly number[], c: readonly number[]): void {
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0] / l, n[1] / l, n[2] / l);
    this.color.push(c[0], c[1], c[2], c[3]);
  }
  face(...i: number[]): void {
    this.index.push(...i);
  }

  /** `vertex`·`face` 번째부터 쌓은 것의 법선을 면에서 구한다. 면의 감긴 쪽은 상관없고, 적어 둔 대강의 쪽에 맞춰 뒤집는다 */
  smooth(vertex: number, face: number): void {
    const { position: p, normal: n, index } = this;
    const sum = new Float64Array((this.count - vertex) * 3);
    for (let f = face; f < index.length; f += 3) {
      const a = index[f] * 3;
      const b = index[f + 1] * 3;
      const c = index[f + 2] * 3;
      const ux = p[b] - p[a];
      const uy = p[b + 1] - p[a + 1];
      const uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a];
      const vy = p[c + 1] - p[a + 1];
      const vz = p[c + 2] - p[a + 2];
      let x = uy * vz - uz * vy;
      let y = uz * vx - ux * vz;
      let z = ux * vy - uy * vx;
      if (x * (n[a] + n[b] + n[c]) + y * (n[a + 1] + n[b + 1] + n[c + 1]) + z * (n[a + 2] + n[b + 2] + n[c + 2]) < 0) {
        x = -x;
        y = -y;
        z = -z;
      }
      for (const i of [a, b, c]) {
        const o = i - vertex * 3;
        sum[o] += x;
        sum[o + 1] += y;
        sum[o + 2] += z;
      }
    }
    for (let o = 0; o < sum.length; o += 3) {
      const l = Math.hypot(sum[o], sum[o + 1], sum[o + 2]);
      if (l < 1e-12) continue;
      for (let k = 0; k < 3; k++) n[vertex * 3 + o + k] = sum[o + k] / l;
    }
  }

  /** 가로 `nu`, 세로 `nv`칸의 그물. `wrap`이면 가로의 끝과 처음이 이어진다 */
  net(nu: number, nv: number, wrap: boolean, at: (u: number, v: number) => { readonly p: readonly number[]; readonly n: readonly number[]; readonly c: readonly number[] }): void {
    const base = this.count;
    const first = this.index.length;
    const row = wrap ? nu : nu + 1;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i < row; i++) {
        const { p, n, c } = at(i / nu, j / nv);
        this.point(p, n, c);
        if (j === nv || (!wrap && i === nu)) continue;
        const a = base + j * row + i;
        const b = base + j * row + ((i + 1) % row);
        this.face(a, b, a + row, b, b + row, a + row);
      }
    }
    this.smooth(base, first);
  }

  geometry(label: string): Geometry {
    return new Geometry(label)
      .setAttribute('position', new Float32Array(this.position), 3)
      .setAttribute('normal', new Float32Array(this.normal), 3)
      .setAttribute('color', new Float32Array(this.color), 4)
      .setIndex(this.index);
  }
}

/** 곧게 선 축을 두고 돌려 깎은 모양. `profile`은 [반지름, 높이]를 아래에서 위로, `bulge`는 둘레 각마다 반지름에 곱하는 몫 */
export function lathe(heap: Heap, at: readonly [number, number], profile: readonly (readonly [number, number])[], sides: number, color: readonly number[], bulge: (a: number, t: number) => number = () => 1): void {
  const last = profile.length - 1;
  heap.net(sides, last, true, (u, v) => {
    const a = u * Math.PI * 2;
    const j = Math.round(v * last);
    const [r, y] = profile[j];
    const [r0, y0] = profile[Math.max(0, j - 1)];
    const [r1, y1] = profile[Math.min(last, j + 1)];
    const k = r * bulge(a, v);
    return { p: [at[0] + Math.cos(a) * k, y, at[1] + Math.sin(a) * k], n: [Math.cos(a) * (y1 - y0), r0 - r1, Math.sin(a) * (y1 - y0)], c: color };
  });
}
