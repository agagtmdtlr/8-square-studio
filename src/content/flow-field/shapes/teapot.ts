import { blend, carve, ellipsoid, placed, type Sdf } from './sdf';

type P2 = readonly [number, number];
type Curve = readonly [P2, P2, P2, P2];

/**
 * 유타 주전자 (Utah Teapot, 1975년 유타 대학교에서 마틴 뉴웰이 만든 모델). 원본 베지에 패치의 제어점을 그대로 쓴다.
 * 몸통·뚜껑·바닥은 축을 도는 면이라 옆모습 곡선(반지름, 높이)만, 손잡이와 주둥이는 가운데 면의 위·아래 곡선(가로, 높이)과 폭만 있으면 된다.
 * 사용 조건은 docs/content/flowField.md "모양의 출처".
 */
const PROFILE: readonly Curve[] = [
  // 바닥 → 몸통 → 테두리 → 뚜껑 → 꼭지
  [[0, 0], [1.425, 0], [1.5, 0.075], [1.5, 0.15]],
  [[1.5, 0.15], [1.5, 0.225], [2, 0.45], [2, 0.9]],
  [[2, 0.9], [2, 1.35], [1.75, 1.875], [1.5, 2.4]],
  [[1.5, 2.4], [1.4375, 2.53125], [1.3375, 2.53125], [1.4, 2.4]],
  [[1.3, 2.4], [1.3, 2.55], [0.4, 2.55], [0.2, 2.7]],
  [[0.2, 2.7], [0, 2.85], [0.8, 3.15], [0, 3.15]],
];

interface Tube {
  readonly upper: Curve;
  readonly lower: Curve;
  /** 폭의 제어 값. 단면이 베지에 반원이라 실제 반폭은 3/4이다 */
  readonly width: readonly [number, number, number, number];
}

const HANDLE: readonly Tube[] = [
  { upper: [[-1.5, 2.25], [-2.5, 2.25], [-3, 2.25], [-3, 1.8]], lower: [[-1.6, 2.025], [-2.3, 2.025], [-2.7, 2.025], [-2.7, 1.8]], width: [0.3, 0.3, 0.3, 0.3] },
  { upper: [[-3, 1.8], [-3, 1.35], [-2.65, 0.9375], [-1.9, 0.6]], lower: [[-2.7, 1.8], [-2.7, 1.575], [-2.5, 1.125], [-2, 0.9]], width: [0.3, 0.3, 0.3, 0.3] },
];
const SPOUT: readonly Tube[] = [
  { upper: [[1.7, 1.425], [2.6, 1.425], [2.3, 2.1], [2.7, 2.4]], lower: [[1.7, 0.6], [3.1, 0.825], [2.4, 2.025], [3.3, 2.4]], width: [0.66, 0.66, 0.25, 0.25] },
];

const bezier = (a: number, b: number, c: number, d: number, t: number): number => {
  const s = 1 - t;
  return s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d;
};
const at = (c: Curve, t: number): P2 => [bezier(c[0][0], c[1][0], c[2][0], c[3][0], t), bezier(c[0][1], c[1][1], c[2][1], c[3][1], t)];

/** 축을 도는 면: 옆모습 다각형까지의 2차원 거리 (안쪽 음수) */
function lathe(): Sdf {
  const points = PROFILE.flatMap((curve) => Array.from({ length: 9 }, (_, i) => at(curve, i / 8)));
  const n = points.length;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return (x, y, z) => {
    const r = Math.sqrt(x * x + z * z);
    let best = Infinity;
    let inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ex = xs[j] - xs[i];
      const ey = ys[j] - ys[i];
      const wx = r - xs[i];
      const wy = y - ys[i];
      const l = ex * ex + ey * ey;
      const t = l > 0 ? Math.min(1, Math.max(0, (wx * ex + wy * ey) / l)) : 0;
      // 축 위의 닫는 변은 면이 아니다
      if (i > 0) best = Math.min(best, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
      if (ys[i] > y !== ys[j] > y && r < (ex * (y - ys[i])) / ey + xs[i]) inside = !inside;
    }
    return inside ? -Math.sqrt(best) : Math.sqrt(best);
  };
}

/** 위·아래 곡선 사이를 채우는 타원 단면의 관. 가운데 선에서 가장 가까운 자리를 찾아 그 단면의 타원으로 잰다 */
function tube(parts: readonly Tube[]): Sdf {
  const rings = parts.flatMap((part, k) =>
    Array.from({ length: 13 }, (_, i) => {
      const [u, l] = [at(part.upper, i / 12), at(part.lower, i / 12)];
      return { x: (u[0] + l[0]) / 2, y: (u[1] + l[1]) / 2, half: Math.hypot(u[0] - l[0], u[1] - l[1]) / 2, wide: 0.75 * bezier(...part.width, i / 12) };
    }).slice(k === 0 ? 0 : 1),
  );
  return (x, y, z) => {
    let best = Infinity;
    let half = 1;
    let wide = 1;
    let flat = 0;
    for (let i = 1; i < rings.length; i++) {
      const a = rings[i - 1];
      const b = rings[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)));
      const d = Math.sqrt((x - a.x - dx * t) ** 2 + (y - a.y - dy * t) ** 2);
      const h = a.half + (b.half - a.half) * t;
      if (d - h >= best) continue;
      best = d - h;
      flat = d;
      half = h;
      wide = a.wide + (b.wide - a.wide) * t;
    }
    return ellipsoid(flat, z, 0, half, wide, 1);
  };
}

/** 주전자. 주둥이가 +X, 가로 21쯤 */
export function teapot(): Sdf {
  const [body, handle, spout] = [lathe(), tube(HANDLE), tube(SPOUT)];
  // 주둥이 끝은 비스듬히 자르고 안을 파서 구멍을 낸다
  const open: Sdf = (x, y, z) => carve(Math.max(spout(x, y, z), y - 2.42), ellipsoid(x - 3.02, y - 2.46, z, 0.24, 0.3, 0.13), 0.04);
  return placed((x, y, z) => blend(blend(body(x, y, z), handle(x, y, z), 0.06), open(x, y, z), 0.1), 3.25, 0.15, 1.55, 0);
}
