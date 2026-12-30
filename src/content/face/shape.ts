import type { Vec3 } from '../../lib/math/math';
import outline from './outline.json';
import shape from './shape.json';

/**
 * 얼굴의 모양 (docs/content/face.md "모양"): 정면 사진에서 짚은 점(`shape.json`)의 깊이를 얇은 판으로 이어 앞면 하나를 만든다.
 * 사진 픽셀 (px, py)가 그대로 텍스처 좌표다. `outline.json`은 줄마다 사람의 왼쪽·오른쪽 끝 (tools/face/bake.py가 잰다).
 * GPU와 DOM에 의존하지 않는다.
 */

/** 카메라 거리. 사진과 같은 원근으로 보이게 깊이만큼 옆 자리를 줄인다 */
export const CAMERA_DISTANCE = 11;
/** 사진에서 화면 가운데가 되는 줄 */
export const CENTER_ROW = 415;
/** 사진 1픽셀의 크기 (장면 단위) */
export const PIXEL = 1 / shape.scale;
/** 목이 도는 점과, 그 위는 다 돌고 아래는 멈추는 줄 */
export const NECK: Vec3 = [0, (CENTER_ROW - 650) * PIXEL, 0.25];
const TURN_ROWS = [715, 850] as const;
/** 안구 반지름 (사진 픽셀) */
const EYE_RADIUS = 46;
const EYE_DEPTH = 190;

/** 사진 자리와 깊이(픽셀) → 장면 자리 */
export function place(px: number, py: number, depth: number): Vec3 {
  const z = depth * PIXEL;
  const k = 1 - z / CAMERA_DISTANCE;
  return [(px - shape.center[0]) * PIXEL * k, (CENTER_ROW - py) * PIXEL * k, z];
}

/** 이 줄이 머리와 함께 도는 몫 (머리 1, 어깨 0) */
export function turnWeight(py: number): number {
  const t = Math.min(1, Math.max(0, (TURN_ROWS[1] - py) / (TURN_ROWS[1] - TURN_ROWS[0])));
  return t * t * (3 - 2 * t);
}

const kernel = (r2: number): number => (r2 > 0 ? 0.5 * r2 * Math.log(r2) : 0);

/** 가우스 소거 (부분 피벗) */
function solve(a: Float64Array[], b: Float64Array): Float64Array {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) {
      const f = a[r][c] / a[c][c];
      if (f === 0) continue;
      for (let k = c; k < n; k++) a[r][k] -= f * a[c][k];
      b[r] -= f * b[c];
    }
  }
  for (let c = n - 1; c >= 0; c--) {
    for (let k = c + 1; k < n; k++) b[c] -= a[c][k] * b[k];
    b[c] /= a[c][c];
  }
  return b;
}

/** 짚은 점을 지나는 깊이 함수 (tools/face/bake.py의 `depth_field`와 같은 식) */
export function depthField(): (px: number, py: number) => number {
  const cx = shape.center[0];
  const points = shape.middle.map(([y, z]) => [cx, y, z]);
  for (const [d, y, z] of shape.sides) points.push([cx - d, y, z], [cx + d, y, z]);
  const n = points.length;
  const xs = Float64Array.from(points, (p) => p[0] / 100);
  const ys = Float64Array.from(points, (p) => p[1] / 100);
  const rows = Array.from({ length: n + 3 }, () => new Float64Array(n + 3));
  const right = new Float64Array(n + 3);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) rows[i][j] = kernel((xs[i] - xs[j]) ** 2 + (ys[i] - ys[j]) ** 2);
    rows[i][i] += shape.smooth / 100;
    rows[i][n] = rows[n][i] = 1;
    rows[i][n + 1] = rows[n + 1][i] = xs[i];
    rows[i][n + 2] = rows[n + 2][i] = ys[i];
    right[i] = points[i][2] / 100;
  }
  const w = solve(rows, right);
  return (px, py) => {
    const x = px / 100;
    const y = py / 100;
    let z = w[n] + w[n + 1] * x + w[n + 2] * y;
    for (let i = 0; i < n; i++) z += w[i] * kernel((x - xs[i]) ** 2 + (y - ys[i]) ** 2);
    return z * 100;
  };
}

/** `from`~`to`에 점을 놓는다. 얼굴(`fine`) 안은 촘촘히 */
function ticks(from: number, to: number, fine: readonly [number, number], small: number, big: number): number[] {
  const out: number[] = [];
  for (let v = from; v < to; v += v >= fine[0] && v < fine[1] ? small : big) out.push(v);
  out.push(to);
  return out;
}

/** 그 줄에서 사람의 왼쪽·오른쪽 끝 */
export function edgesAt(py: number): readonly [number, number] {
  const rows = outline as number[][];
  const at = Math.min(rows.length - 1.001, Math.max(0, (py - rows[0][0]) / (rows[1][0] - rows[0][0])));
  const i = Math.floor(at);
  const t = at - i;
  return [rows[i][1] + (rows[i + 1][1] - rows[i][1]) * t, rows[i][2] + (rows[i + 1][2] - rows[i][2]) * t];
}

export interface FaceMesh {
  readonly columns: number;
  readonly rows: number;
  /** 움직이지 않은 자리 */
  readonly rest: Float32Array;
  /** 사진 자리 (0~1, 위가 0) */
  readonly uv: Float32Array;
  /** 줄마다 머리와 함께 도는 몫 */
  readonly weight: Float32Array;
  readonly index: Uint32Array;
}

/** 윤곽 밖으로 남기는 여유 (픽셀). 윤곽은 셰이더가 그림의 투명도로 자른다 */
const MARGIN = 9;

export function buildFace(): FaceMesh {
  const depth = depthField();
  const xs = ticks(0, shape.size, [280, 744], 4, 12);
  const ys = ticks(64, 976, [64, 744], 4, 12);
  const columns = xs.length;
  const rows = ys.length;
  const rest = new Float32Array(columns * rows * 3);
  const uv = new Float32Array(columns * rows * 2);
  const weight = new Float32Array(rows);
  const index: number[] = [];
  const kept = (i: number, j: number): boolean => {
    const [l, r] = edgesAt(ys[j]);
    return xs[i] > l - MARGIN && xs[i] < r + MARGIN;
  };
  for (let j = 0; j < rows; j++) {
    weight[j] = turnWeight(ys[j]);
    const [l, r] = edgesAt(ys[j]);
    for (let i = 0; i < columns; i++) {
      const a = j * columns + i;
      // 윤곽 밖은 끝의 깊이를 이어 쓴다 (바깥에서는 짚은 점이 없어 판이 멋대로 휜다)
      const p = place(xs[i], ys[j], depth(Math.min(r + 4, Math.max(l - 4, xs[i])), ys[j]));
      rest.set(p, a * 3);
      uv[a * 2] = xs[i] / shape.size;
      uv[a * 2 + 1] = ys[j] / shape.size;
      if (i + 1 < columns && j + 1 < rows && (kept(i, j) || kept(i + 1, j) || kept(i, j + 1) || kept(i + 1, j + 1))) {
        index.push(a, a + columns, a + 1, a + 1, a + columns, a + columns + 1);
      }
    }
  }
  return { columns, rows, rest, uv, weight, index: Uint32Array.from(index) };
}

/** 눈 하나: 안구 가운데(머리 기준 장면 자리)와 반지름, 눈꺼풀 선 [x, 위, 아래] (사진 픽셀) */
export interface EyeShape {
  readonly center: Vec3;
  readonly radius: number;
  readonly lids: readonly (readonly [number, number, number])[];
}

export const EYES: readonly EyeShape[] = shape.eyes.map((eye) => {
  // 눈동자가 사진 자리에 보이도록 안구 앞면의 깊이에서 원근을 맞춘다
  const front = place(eye.center[0], eye.center[1], EYE_DEPTH + EYE_RADIUS);
  return {
    center: [front[0], front[1], EYE_DEPTH * PIXEL],
    radius: EYE_RADIUS * PIXEL,
    lids: eye.lids as unknown as [number, number, number][],
  };
});
