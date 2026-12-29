import { GeometryAttribute, GeometryWriter, type Geometry } from '../../lib/geometry';

/**
 * 샘플의 몸 "뭉게 쿠션" (docs/content/materials.md "몸"): 원 다섯을 부드럽게 이은 윤곽을 앞뒤로 부풀리고, 둘레에 납작한 이음선 띠를 두른다.
 * 가운데는 도톰하고 가장자리로 갈수록 얇다. 메시와 누른 자리 찾기가 이 파일의 값을 같이 쓴다.
 */

type Vec3 = readonly [number, number, number];

export const CUSHION = {
  /** 윤곽을 이루는 원: 가운데 x, y, 반지름 */
  circles: [
    [-0.56, -0.28, 0.44],
    [0.52, -0.24, 0.48],
    [-0.1, 0.18, 0.58],
    [0, -0.22, 0.5],
    [0.5, 0.14, 0.36],
  ],
  /** 원을 잇는 부드러움: 윤곽 / 안쪽(골을 얕게) */
  join: 0.14,
  joinInner: 0.34,
  /** 안쪽 부드러움으로 넘어가는 깊이 */
  innerFrom: 0.22,
  /** 가장자리에서 이만큼 들어오면 두께가 다 찬다 */
  reach: 0.36,
  /** 부푼 두께(한쪽)와 가운데에 더하는 두께, 그 폭(제곱) */
  depth: 0.35,
  dome: 0.09,
  domeWidth: 0.8,
  /** 부푸는 곡선의 두 지수: 1 − (1 − e)^a 를 b제곱 */
  curveA: 2.4,
  curveB: 0.55,
  /** 이음선 띠의 두께(한쪽)와 몸 밖으로 나온 폭 */
  lip: 0.032,
  lipOut: 0.055,
} as const;

/** 눈: 가운데에서 떨어진 가로, 높이, 눌린 자국의 반지름과 깊이 */
export const EYE = { x: 0.27, y: -0.16, radius: 0.15, depth: 0.05 } as const;
/** 몸을 감싸는 구의 반지름 */
export const BODY_RADIUS = 1.13;
/** 몸의 위·아래 끝 (이음선 띠까지) */
export const BODY_TOP = 0.82;
export const BODY_BOTTOM = -0.78;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const smoothMin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const union = (x: number, y: number, k: number) => {
  let d = Infinity;
  for (const [cx, cy, r] of CUSHION.circles) {
    const c = Math.hypot(x - cx, y - cy) - r;
    d = d === Infinity ? c : smoothMin(d, c, k);
  }
  return d;
};

/** 앞에서 본 윤곽까지의 거리 (안이 −) */
export const cushionOutline = (x: number, y: number): number => union(x, y, CUSHION.join);

/** 윤곽에서 들어온 깊이: 윤곽 가까이는 윤곽 그대로, 안쪽은 원 사이의 골을 얕게 편다 */
function inset(x: number, y: number): number {
  const sharp = -union(x, y, CUSHION.join);
  if (sharp <= 0) return sharp;
  return sharp + (-union(x, y, CUSHION.joinInner) - sharp) * smoothstep(0, CUSHION.innerFrom, sharp);
}

/** 가장자리 정도: 윤곽 0 → 두께가 다 찬 곳 1 */
export const cushionEdge = (x: number, y: number): number => clamp01(inset(x, y) / CUSHION.reach);

const swell = (x: number, y: number) => CUSHION.depth + CUSHION.dome * Math.max(0, 1 - (x * x + y * y) / CUSHION.domeWidth);

/** 가운데 면에서 앞면까지의 높이 (눈 자국 빼고) */
export function cushionHeight(x: number, y: number): number {
  return CUSHION.lip + swell(x, y) * Math.pow(1 - Math.pow(1 - cushionEdge(x, y), CUSHION.curveA), CUSHION.curveB);
}

/** 눈 자국이 눌린 깊이 */
export function eyeDent(x: number, y: number): number {
  const d = Math.min(Math.hypot(x - EYE.x, y - EYE.y), Math.hypot(x + EYE.x, y - EYE.y));
  return EYE.depth * (1 - smoothstep(EYE.radius * 0.45, EYE.radius, d));
}

/** 몸 겉까지의 어림 거리 (밖이 +). 광선을 따라갈 때 쓴다: 실제 거리보다 크지 않게 `MARCH_SCALE`을 곱해 걷는다 */
export function cushionDistance(p: Vec3): number {
  const [x, y] = p;
  const z = Math.abs(p[2]);
  const a = Math.max(0, 1 - inset(x, y) / CUSHION.reach);
  const depth = swell(x, y);
  const up = Math.max(0, z - CUSHION.lip) / depth;
  const body = (Math.sqrt(Math.pow(a, CUSHION.curveA) + Math.pow(up, 1 / CUSHION.curveB)) - 1) * Math.min(CUSHION.reach, depth);
  const lip = Math.max(cushionOutline(x, y) - CUSHION.lipOut, z - CUSHION.lip);
  return Math.min(body, lip);
}

const MARCH_SCALE = 0.7;
const HIT = 0.004;

/** 몸 좌표의 광선(`dir`은 단위 벡터)이 몸에 처음 닿는 점. 안 닿으면 null */
export function cushionHit(origin: Vec3, dir: Vec3): [number, number, number] | null {
  const b = origin[0] * dir[0] + origin[1] * dir[1] + origin[2] * dir[2];
  const c = origin[0] ** 2 + origin[1] ** 2 + origin[2] ** 2 - BODY_RADIUS ** 2;
  const disc = b * b - c;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  let t = Math.max(0, -b - root);
  const end = -b + root;
  for (let i = 0; i < 96 && t < end; i++) {
    const p: [number, number, number] = [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
    const d = cushionDistance(p);
    if (d < HIT) return p;
    t += d * MARCH_SCALE;
  }
  return null;
}

/** 그늘을 잴 거리들과 방향 수 */
const SHADE_REACH = [0.07, 0.16, 0.3];
const SHADE_WAYS = 8;
/** 그늘을 잴 때 읽는 높이 판: 한 칸의 크기. 꼭짓점마다 높이 식을 스물네 번 푸는 대신 판에서 읽는다 */
const HEIGHT_CELL = 0.03;
/** 그늘의 짙기 */
const SHADE_DEPTH = 1.7;

/** `cushionHeight`를 미리 구워 둔 판. 칸 사이는 이어 읽는다 (그늘처럼 흐린 값에만 쓴다) */
function heightGrid(): (x: number, y: number) => number {
  const half = Math.ceil((BODY_RADIUS + SHADE_REACH[SHADE_REACH.length - 1]) / HEIGHT_CELL) + 1;
  const size = half * 2 + 1;
  const heights = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) heights[j * size + i] = cushionHeight((i - half) * HEIGHT_CELL, (j - half) * HEIGHT_CELL);
  return (x, y) => {
    const u = x / HEIGHT_CELL + half;
    const v = y / HEIGHT_CELL + half;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const at = j * size + i;
    const low = heights[at] + (heights[at + 1] - heights[at]) * (u - i);
    const high = heights[at + size] + (heights[at + size + 1] - heights[at + size]) * (u - i);
    return low + (high - low) * (v - j);
  };
}

/**
 * 겉의 한 점이 둘레의 몸에 얼마나 둘러싸였나 (열린 곳 1, 깊은 골 0에 가까움). `surface`는 그 면의 높이다.
 * 점의 접평면 위로 솟은 이웃이 하늘을 가리는 만큼을 방향마다 더한다. 골·눈 자국·이음선 안쪽이 어두워진다.
 */
function openness(surface: (x: number, y: number) => number, x: number, y: number, z: number, slopeX: number, slopeY: number): number {
  let hidden = 0;
  for (let k = 0; k < SHADE_WAYS; k++) {
    const angle = (k / SHADE_WAYS) * Math.PI * 2;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const slope = slopeX * dx + slopeY * dy;
    let steepest = slope;
    for (const reach of SHADE_REACH) steepest = Math.max(steepest, (surface(x + dx * reach, y + dy * reach) - z) / reach);
    hidden += steepest / Math.hypot(1, steepest) - slope / Math.hypot(1, slope);
  }
  return 1 - Math.min(1, (SHADE_DEPTH * hidden) / SHADE_WAYS);
}

/** 앞면의 고리를 눈 둘레에 더 촘촘히 놓는다 (반지름에 대한 몫 0~1) */
function ringShares(front: boolean): number[] {
  const shares: number[] = [];
  const add = (from: number, to: number, count: number) => {
    for (let i = 1; i <= count; i++) shares.push(from + ((to - from) * i) / count);
  };
  if (front) {
    add(0, 0.12, 2);
    add(0.12, 0.52, 16);
    add(0.52, 0.7, 4);
  } else {
    add(0, 0.7, 7);
  }
  // 가장자리로 갈수록 가파르니 촘촘히
  for (let i = 1; i <= 11; i++) shares.push(0.7 + 0.3 * Math.sin((Math.PI / 2) * (i / 11)));
  return shares;
}

/**
 * 쿠션 메시. 앞은 +z. uv.x = 가장자리 정도(윤곽 0 → 안쪽 1), uv.y = 두께(0~1): 재질이 가장자리 빛과 속 깊이를 정할 때 읽는다.
 * 꼭짓점 색에는 골의 그늘(`openness`)이 들어 있다: 꼭짓점 색을 곱하는 흰 점토(공용 PBR)만 읽는다.
 */
export function cushionGeometry(segments = 112): Geometry {
  const w = new GeometryWriter();
  const shade: number[] = [];
  const heightAt = heightGrid();
  const thickest = CUSHION.lip + CUSHION.depth + CUSHION.dome;
  const angles = Array.from({ length: segments }, (_, i) => (i / segments) * Math.PI * 2);
  // 윤곽은 가운데에서 보아 방향마다 한 번만 만난다
  const radii = angles.map((angle) => {
    let lo = 0;
    let hi = 2;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (cushionOutline(Math.cos(angle) * mid, Math.sin(angle) * mid) < 0) lo = mid;
      else hi = mid;
    }
    return lo;
  });
  const outward = angles.map((angle, i) => {
    const x = Math.cos(angle) * radii[i];
    const y = Math.sin(angle) * radii[i];
    const gx = cushionOutline(x + 1e-3, y) - cushionOutline(x - 1e-3, y);
    const gy = cushionOutline(x, y + 1e-3) - cushionOutline(x, y - 1e-3);
    const length = Math.hypot(gx, gy);
    return [gx / length, gy / length] as const;
  });
  for (const side of [1, -1]) {
    const surface = (x: number, y: number) => cushionHeight(x, y) - (side > 0 ? eyeDent(x, y) : 0);
    const around = (x: number, y: number) => heightAt(x, y) - (side > 0 ? eyeDent(x, y) : 0);
    const point = (x: number, y: number) => {
      const e = 3e-3;
      const gx = (surface(x + e, y) - surface(x - e, y)) / (2 * e);
      const gy = (surface(x, y + e) - surface(x, y - e)) / (2 * e);
      const length = Math.hypot(gx, gy, 1);
      shade.push(openness(around, x, y, surface(x, y), gx, gy));
      return w.vertex(x, y, side * surface(x, y), -gx / length, -gy / length, side / length, cushionEdge(x, y), cushionHeight(x, y) / thickest);
    };
    const center = point(0, 0);
    const rows = ringShares(side > 0).map((share) => angles.map((angle, i) => point(Math.cos(angle) * radii[i] * share, Math.sin(angle) * radii[i] * share)));
    // 이음선 띠: 납작하게 나와 끝을 둥글게 접는다
    const { lip, lipOut } = CUSHION;
    for (const [out, turn] of [[0, 1], [lipOut - lip, 1], [lipOut - lip, 0.66], [lipOut - lip, 0.33], [lipOut - lip, 0]] as const) {
      const phi = (Math.PI / 2) * turn;
      rows.push(
        angles.map((angle, i) => {
          const [ox, oy] = outward[i];
          const reach = out + Math.cos(phi) * lip;
          // 띠의 안쪽은 부푼 몸에 가려 어둡고, 밖으로 나올수록 열린다
          shade.push(out === 0 ? 0.35 : 0.85 + 0.15 * (1 - turn));
          return w.vertex(Math.cos(angle) * radii[i] + ox * reach, Math.sin(angle) * radii[i] + oy * reach, side * Math.sin(phi) * lip, ox * Math.cos(phi), oy * Math.cos(phi), side * Math.sin(phi), 0, lip / thickest);
        }),
      );
    }
    const face = (a: number, b: number, c: number) => (side > 0 ? w.triangle(a, b, c) : w.triangle(a, c, b));
    for (let i = 0; i < segments; i++) {
      const n = (i + 1) % segments;
      face(center, rows[0][i], rows[0][n]);
      for (let j = 1; j < rows.length; j++) {
        face(rows[j - 1][i], rows[j][i], rows[j][n]);
        face(rows[j - 1][i], rows[j][n], rows[j - 1][n]);
      }
    }
  }
  return w.finish('cushion').setAttribute('color', GeometryAttribute.float(shade.flatMap((open) => [open, open, open, 1]), 4));
}
