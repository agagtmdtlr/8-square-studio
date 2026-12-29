import {
  boxGeometry, CatmullRomCurve3, cylinderGeometry, type Geometry, latheGeometry, mergeGeometries, sphereGeometry, torusGeometry, tubeGeometry,
} from '../../src/lib/geometry';
import { createRandom } from '../../src/lib/math/random';
import { Vector3 } from '../../src/lib/math/vector';

/** 손으로 빚은 점토 모양 (docs/lib/clay.md "모양"): 기본 도형을 손자국처럼 울퉁불퉁하게 밀고 법선을 다시 낸다. GPU·DOM을 모른다 */

const hash = (x: number, y: number, z: number, seed: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const smooth = (t: number) => t * t * (3 - 2 * t);

/** 칸 값 노이즈 (-1~1) */
export function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = smooth(x - ix), fy = smooth(y - iy), fz = smooth(z - iz);
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = (k >> 1) & 1, dz = k >> 2;
    sum += hash(ix + dx, iy + dy, iz + dz, seed) * (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz);
  }
  return sum * 2 - 1;
}

/** 같은 자리의 꼭짓점을 묶어 부드러운 법선을 다시 낸다 */
function smoothNormals(geometry: Geometry): Geometry {
  const position = geometry.attribute('position').array;
  const count = geometry.vertexCount;
  const owner = new Int32Array(count);
  const seen = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(position[i * 3] * 2e4)},${Math.round(position[i * 3 + 1] * 2e4)},${Math.round(position[i * 3 + 2] * 2e4)}`;
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    owner[i] = first ?? i;
  }
  const sum = new Float64Array(count * 3);
  const index = geometry.index!;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
    const ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2];
    const vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const corner of [index[t], index[t + 1], index[t + 2]]) for (let k = 0; k < 3; k++) sum[owner[corner] * 3 + k] += n[k];
  }
  const normal = geometry.attribute('normal').array;
  for (let i = 0; i < count; i++) {
    const o = owner[i] * 3;
    const l = Math.hypot(sum[o], sum[o + 1], sum[o + 2]) || 1;
    for (let k = 0; k < 3; k++) normal[i * 3 + k] = sum[o + k] / l;
  }
  return geometry.markChanged();
}

/** 표면을 손으로 누른 것처럼 민다. `amount`는 밀리는 거리, `size`는 자국 크기 */
export function knead(geometry: Geometry, seed: number, amount: number, size: number): Geometry {
  smoothNormals(geometry);
  const p = geometry.attribute('position').array;
  const n = geometry.attribute('normal').array;
  for (let i = 0; i < p.length; i += 3) {
    const [x, y, z] = [p[i] / size, p[i + 1] / size, p[i + 2] / size];
    const push = (noise3(x, y, z, seed) * 0.7 + noise3(x * 2.3, y * 2.3, z * 2.3, seed + 9) * 0.3) * amount;
    for (let k = 0; k < 3; k++) p[i + k] += n[i + k] * push;
  }
  return smoothNormals(geometry);
}

/** 점토 판·벽돌: 모서리가 뭉툭한 상자 */
export function clayBox(width: number, height: number, depth: number, radius: number, seed: number, amount = 0.008, size = 0.14): Geometry {
  const cells = (v: number) => Math.max(4, Math.min(48, Math.round(v / 0.05)));
  const g = boxGeometry({ width, height, depth, widthSegments: cells(width), heightSegments: cells(height), depthSegments: cells(depth) });
  const p = g.attribute('position').array;
  const half = [width / 2, height / 2, depth / 2];
  const r = Math.min(radius, ...half);
  for (let i = 0; i < p.length; i += 3) {
    // 가장자리 칸을 모서리 쪽으로 모아 둥근 모서리에 칸을 남긴다
    const q = [0, 1, 2].map((k) => {
      const t = p[i + k] / half[k];
      return Math.sign(t) * (1 - Math.pow(Math.max(0, 1 - Math.abs(t)), 1.35)) * half[k];
    });
    const inner = q.map((v, k) => Math.max(-(half[k] - r), Math.min(half[k] - r, v)));
    const d = q.map((v, k) => v - inner[k]);
    const l = Math.hypot(d[0], d[1], d[2]);
    for (let k = 0; k < 3; k++) p[i + k] = l > 0 ? inner[k] + (d[k] / l) * Math.min(l, r) : q[k];
  }
  return knead(g, seed, amount, size);
}

/** 점토 공. `squash`는 축마다 늘이는 배율 */
export function clayBall(radius: number, squash: readonly [number, number, number], seed: number, amount = radius * 0.05, detail = 32): Geometry {
  return knead(sphereGeometry({ radius, widthSegments: detail, heightSegments: Math.round(detail * 0.6) }).scale(squash[0], squash[1], squash[2]), seed, amount, Math.max(radius * 0.7, 0.03));
}

/** `y` 아래로 내려간 꼭짓점을 그 높이에 모은다 (밑을 판판하게 자른 모양) */
export function cutBelow(geometry: Geometry, y: number): Geometry {
  const p = geometry.attribute('position').array;
  for (let i = 1; i < p.length; i += 3) p[i] = Math.max(p[i], y);
  return geometry.markChanged();
}

/** 손바닥으로 민 점토 가락 */
export function clayRoll(points: readonly (readonly [number, number, number])[], radius: number, seed: number, segments = points.length * 8, radial = 12): Geometry {
  const curve = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
  const ends = [points[0], points[points.length - 1]].map(([x, y, z]) => sphereGeometry({ radius, widthSegments: radial, heightSegments: 8 }).translate(x, y, z));
  return knead(mergeGeometries([tubeGeometry(curve, { tubularSegments: segments, radius, radialSegments: radial }), ...ends]), seed, radius * 0.12, radius * 2.2);
}

/** 돌려 빚은 그릇·상: 옆모습 [반지름, 높이] */
export function clayTurned(profile: readonly (readonly [number, number])[], seed: number, amount = 0.008): Geometry {
  // 옆모습을 잘게 나눠 손자국이 앉을 칸을 만든다
  const points: [number, number][] = [];
  profile.forEach(([r, y], i) => {
    if (i === 0) return void points.push([r, y]);
    const [r0, y0] = profile[i - 1];
    const n = Math.max(1, Math.round(Math.hypot(r - r0, y - y0) / 0.03));
    for (let k = 1; k <= n; k++) points.push([r0 + ((r - r0) * k) / n, y0 + ((y - y0) * k) / n]);
  });
  return knead(latheGeometry({ points, segments: 44 }), seed, amount, 0.11);
}

/** 달팽이처럼 만 깔개: 두 색 가락이 번갈아 감긴다. `arm`은 0·1 */
export function rugCoil(arm: number, turns: number, pitch: number, seed: number): Geometry {
  const points: [number, number, number][] = [];
  const total = Math.round(turns * 14);
  for (let i = 0; i <= total; i++) {
    const a = (i / 14) * Math.PI * 2;
    const r = 0.02 + (a / (Math.PI * 2)) * pitch * 2;
    points.push([Math.cos(a + arm * Math.PI) * r, 0, Math.sin(a + arm * Math.PI) * r]);
  }
  return clayRoll(points, pitch * 0.54, seed, total * 3, 10).scale(1, 0.55, 1);
}

/** 통통한 잎: 가운데 골이 난 납작한 물방울. 밑동이 원점, +Y로 뻗고 앞이 +Z다 */
export function clayLeaf(length: number, width: number, bend: number, seed: number): Geometry {
  const g = sphereGeometry({ radius: 1, widthSegments: 28, heightSegments: 20 });
  const p = g.attribute('position').array;
  for (let i = 0; i < p.length; i += 3) {
    const t = (p[i + 1] + 1) / 2;
    const wide = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.75)), 0.35) * (1 - 0.35 * t);
    const x = p[i] * width * 0.5 * wide;
    const y = t * length;
    const groove = p[i + 2] > 0 ? 0.35 * Math.exp(-(p[i] * p[i]) / 0.012) : 0;
    const z = p[i + 2] * 0.028 * (1 - groove) - bend * t * t * length + Math.abs(x) * 0.25;
    p[i] = x;
    p[i + 1] = y;
    p[i + 2] = z;
  }
  return knead(g, seed, 0.004, 0.07);
}

/** 도넛 몸과 그 위에 흘러내린 설탕 옷 */
export function donut(radius: number, tube: number, seed: number): { readonly dough: Geometry; readonly icing: Geometry } {
  const ring = (r: number) => torusGeometry({ radius, tube: r, radialSegments: 18, tubularSegments: 40 }).rotateX(-Math.PI / 2);
  const icing = ring(tube * 1.1);
  const p = icing.attribute('position').array;
  for (let i = 0; i < p.length; i += 3) {
    const drip = noise3(Math.atan2(p[i + 2], p[i]) * 1.7 + 5, 0, 0, seed) * tube * 0.35;
    if (p[i + 1] < drip) p[i + 1] = drip - (drip - p[i + 1]) * 0.12;
  }
  return { dough: knead(ring(tube), seed, tube * 0.07, tube), icing: knead(icing, seed + 1, tube * 0.05, tube) };
}

/** 웅크린 고양이: 몸·머리·귀·꼬리·볼. 바닥이 y = 0, 앞이 +Z */
export function sleepingCat(): { readonly fur: Geometry; readonly cream: Geometry; readonly dark: Geometry } {
  const ear = (side: number) => cylinderGeometry({ radiusTop: 0.008, radiusBottom: 0.036, height: 0.065, radialSegments: 14, heightSegments: 5 }).rotateZ(-side * 0.3).translate(0.13 + side * 0.052, 0.222, 0.115);
  const tail = Array.from({ length: 9 }, (_, i): [number, number, number] => {
    const a = 2.7 + (i / 8) * 2.5;
    return [Math.cos(a) * 0.225 - 0.01, 0.045, -Math.sin(a) * 0.17 + 0.02];
  });
  const fur = mergeGeometries([
    clayBall(0.2, [1.12, 0.72, 0.86], 51, 0.009, 40).translate(-0.02, 0.14, 0),
    clayBall(0.098, [1.05, 0.86, 0.94], 52, 0.004).translate(0.13, 0.135, 0.12),
    knead(ear(-1), 53, 0.003, 0.04),
    knead(ear(1), 54, 0.003, 0.04),
    clayRoll(tail, 0.034, 55),
  ]);
  const muzzle = (side: number) => clayBall(0.03, [1, 0.8, 0.75], 60 + side, 0.001, 18).translate(0.13 + side * 0.024, 0.112, 0.202);
  const eye = (side: number) => clayRoll([[0.13 + side * 0.062, 0.147, 0.197], [0.13 + side * 0.046, 0.139, 0.206], [0.13 + side * 0.03, 0.146, 0.21]], 0.0042, 63 + side, 10, 7);
  return {
    fur,
    cream: mergeGeometries([muzzle(-1), muzzle(1)]),
    dark: mergeGeometries([eye(-1), eye(1), clayBall(0.011, [1.2, 0.8, 0.8], 66, 0, 12).translate(0.13, 0.13, 0.226)]),
  };
}

/** 골이 난 점토 막대 (문구점 점토 한 가락) */
export function clayStick(length: number, seed: number): Geometry {
  const g = clayBox(length, 0.1, 0.16, 0.02, seed, 0.004, 0.12);
  const p = g.attribute('position').array;
  for (let i = 0; i < p.length; i += 3) if (p[i + 1] > 0.02) p[i + 1] -= 0.012 * (0.5 + 0.5 * Math.cos((p[i + 2] / 0.16) * Math.PI * 8));
  return smoothNormals(g);
}

/** 벽에 붙인 점토 방울 무늬 (벽 좌표 x·y, 앞이 +Z). `skip`이 참인 자리는 비운다 */
export function wallDots(width: number, height: number, gap: number, skip: (x: number, y: number) => boolean): Geometry {
  const random = createRandom(12);
  const dots: Geometry[] = [];
  let row = 0;
  for (let y = gap * 0.6; y < height - 0.08; y += gap * 0.86, row++)
    for (let x = -width / 2 + gap * (row % 2 ? 0.5 : 1); x < width / 2 - 0.08; x += gap) {
      if (skip(x, y)) continue;
      const r = 0.033 + random() * 0.007;
      dots.push(clayBall(r, [1, 0.94 + random() * 0.12, 0.45], dots.length + 100, r * 0.08, 14).translate(x + (random() - 0.5) * 0.02, y + (random() - 0.5) * 0.02, 0));
    }
  return mergeGeometries(dots);
}

/** 둥근 막대 하나 (y축으로 길이 1, 밑동이 원점): 등의 팔, 삼각대 다리 */
export const rod = (radius: number): Geometry => cylinderGeometry({ radiusTop: radius, radiusBottom: radius, height: 1, radialSegments: 16 }).translate(0, 0.5, 0);

