import { cross, normalize, sub, type Vec3 } from '../../../lib/math/math';
import { TV_CABINET_BOTTOM, TV_SHAPE, tvScreenDepths } from '../../../lib/tv/tvShape';
import { FOLD_DIRECTION, meadowPoint } from '../objects/meadowTerrain';
import { RAIN, rainVelocity } from '../objects/rain';
import type { LightningStrike } from '../objects/lightning';
import type { WindFrame } from '../objects/wind';
import { TUNED } from '../tuning';

/**
 * 초원 그림(`graphics/gpu/`)이 쓰는 모양·값 (docs/content/meadow.md "그리기 길").
 * three.js도 GPU도 모른다: 격자·잎·빗줄기·번개 마디의 꼭짓점 배열, 잎 색이 녹아드는 땅 색, 비가 흐른 거리.
 */

/**
 * 땅 격자의 한 축에 놓는 눈금 (펼친 땅의 수평 좌표). 걸을 수 있는 곳(±`inner`)은 `spacing`으로 촘촘하고, 밖은 `growth`배씩 성겨져 `outer`까지 간다.
 * 두 축은 땅이 접히는 쪽과 접히는 줄이다 (`FOLD_DIRECTION`).
 */
export const GROUND_GRID = { spacing: 2.6, inner: 240, outer: 1500, growth: 1.06, maxStep: 24 };

export function groundTicks(): number[] {
  const { spacing, inner, outer, growth, maxStep } = GROUND_GRID;
  const half = [0];
  for (let step = spacing; half[half.length - 1] < outer; ) {
    const at = half[half.length - 1];
    if (at >= inner) step = Math.min(maxStep, step * growth);
    half.push(at + step);
  }
  return [...half.slice(1).map((v) => -v).reverse(), ...half];
}

/** 휜 땅의 메시: 자리, 법선, 펼친 땅의 수평 좌표(uv), 위에서 보아 반시계 방향 색인. 땅은 움직이지 않으므로 한 번만 짓는다 */
export function groundArrays(): { positions: Float32Array; normals: Float32Array; lands: Float32Array; indices: Uint32Array } {
  const ticks = groundTicks();
  const n = ticks.length;
  const [fx, fz] = FOLD_DIRECTION;
  const positions = new Float32Array(n * n * 3);
  const normals = new Float32Array(n * n * 3);
  const lands = new Float32Array(n * n * 2);
  const e = 1.2;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = ticks[i] * fx - ticks[j] * fz;
      const z = ticks[i] * fz + ticks[j] * fx;
      const k = j * n + i;
      const normal = normalize(cross(sub(meadowPoint(x, z + e), meadowPoint(x, z - e)), sub(meadowPoint(x + e, z), meadowPoint(x - e, z))));
      positions.set(meadowPoint(x, z), k * 3);
      normals.set(normal, k * 3);
      lands.set([x, z], k * 2);
    }
  }
  const indices = new Uint32Array((n - 1) * (n - 1) * 6);
  let k = 0;
  for (let j = 0; j + 1 < n; j++) {
    for (let i = 0; i + 1 < n; i++) {
      const a = j * n + i;
      indices.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], k);
      k += 6;
    }
  }
  return { positions, normals, lands, indices };
}

/**
 * 잎의 모양. 키는 무릎에서 허리쯤이라 먼 땅이 풀 위로 보인다 (2026-12-31, 화면 절반을 가리던 0.9~1.6에서 낮추고 가늘게 했다).
 * `pushReach`는 몸이 잎을 눕히는 수평 거리(몸 반지름의 배수)로, 캐릭터 둘레가 풀숲 속에서 트여 보이게 한다.
 * 잎 색의 채도(`saturation`)는 흐린 날의 회색 빛에 맞춰 낮춘다. 먼 잎은 같은 채도의 땅 색으로 녹는다.
 * 값은 튜닝(`tuning.ts`의 grass: 키·폭·밀어내기·색·채도·녹는 거리)이고, 층이 프레임마다 재질 값으로 옮긴다.
 */
export const GRASS_BLADE = TUNED.grass;

/**
 * 잔디 격자. 가까울수록 촘촘하고, 멀수록 성기고 잎이 넓고 마디(`segments`)가 적다. 이웃 격자는 카메라 거리 `band`로 몫을 나눠 맞물린다.
 * 격자 가운데는 카메라에서 바라보는 쪽으로 `ahead`만큼 앞이다.
 */
export const GRASS_RINGS = [
  { spacing: 0.085, size: 400, ahead: 13, band: [-2, -1, 14, 20], widthScale: 1, segments: 5 },
  { spacing: 0.27, size: 330, ahead: 34, band: [14, 20, 50, 64], widthScale: 2.6, segments: 3 },
  { spacing: 0.85, size: 280, ahead: 95, band: [50, 64, 140, 190], widthScale: 7, segments: 2 },
] as const;

/** 밑동에서 끝으로 가며 가늘어지는 잎 하나: 자리 (x 폭 방향 -0.5~0.5, y 밑동 0~끝 1, z 0)와 색인 */
export function bladeArrays(segments: number): { positions: Float32Array; indices: Uint16Array } {
  const position: number[] = [];
  for (let i = 0; i < segments; i++) {
    const t = i / segments;
    position.push(-0.5, t, 0, 0.5, t, 0);
  }
  position.push(0, 1, 0);
  const index: number[] = [];
  for (let i = 0; i < segments - 1; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const last = (segments - 1) * 2;
  index.push(last, last + 1, segments * 2);
  return { positions: new Float32Array(position), indices: new Uint16Array(index) };
}

/** 격자 가운데 칸 (월드 칸 번호): 카메라에서 보는 쪽으로 `ahead`만큼 앞. 칸에 맞춰 옮겨야 잎이 카메라를 따라 미끄러지지 않는다 */
export function grassGridCenter(ring: (typeof GRASS_RINGS)[number], position: readonly number[], forward: readonly [number, number]): [number, number] {
  return [Math.round((position[0] + forward[0] * ring.ahead) / ring.spacing), Math.round((position[2] + forward[1] * ring.ahead) / ring.spacing)];
}

/** 카메라가 보는 수평 방향 (x, z 단위 벡터) */
export function cameraForward(position: readonly number[], target: readonly number[]): [number, number] {
  const fx = target[0] - position[0];
  const fz = target[2] - position[2];
  const fl = Math.hypot(fx, fz) || 1;
  return [fx / fl, fz / fl];
}

/** 프레임 사이 시간이 이보다 길면(탭을 숨겼다 돌아옴 등) 이만큼만 흐른 것으로 친다. */
const MAX_FRAME_SECONDS = 0.1;

/** 빗줄기 사각형 (폭 방향, 머리→꼬리) 두 삼각형 */
export const RAIN_CORNERS = new Float32Array([-1, 0, 1, 0, 1, 1, -1, 0, 1, 1, -1, 1]);

/**
 * 비가 흐른 거리: 떨어진 거리와 바람에 밀린 수평 거리를 프레임마다 쌓는다 (바람 방향이 바뀌어도 줄기가 튀지 않게, 밀린 거리는 그때의 바람 속도로 더한다).
 * 상자 크기로 되감아 수가 커지지 않게 한다. 셰이더가 상자 크기로 나머지를 구하고, 떨어지는 빠르기 몫이 1/60 단위라 결과는 같다.
 */
export class RainMotion {
  fall = 0;
  readonly drift: [number, number] = [0, 0];
  velocity: Vec3 = [0, 0, 0];
  private lastTime: number | undefined;

  advance(wind: WindFrame): void {
    const dt = this.lastTime === undefined ? 0 : Math.max(0, Math.min(MAX_FRAME_SECONDS, wind.time - this.lastTime));
    this.lastTime = wind.time;
    const velocity = rainVelocity(wind);
    const size = RAIN.radius * 2;
    const height = RAIN.below + RAIN.above;
    this.fall = (this.fall + RAIN.fallSpeed * dt) % (height * 60);
    this.drift[0] = (this.drift[0] + velocity[0] * dt) % size;
    this.drift[1] = (this.drift[1] + velocity[2] * dt) % size;
    this.velocity = velocity;
  }

  /** 빗줄기 색 (화면 출력값 sRGB): 하늘색(배경)과 흰색을 `brighten` 몫으로 섞는다 */
  static color(background: Vec3): Vec3 {
    const k = RAIN.brighten;
    return [background[0] + (1 - background[0]) * k, background[1] + (1 - background[1]) * k, background[2] + (1 - background[2]) * k];
  }
}

/** 화소 하나가 거리 1에서 덮는 폭 */
export const pixelSize = (fovY: number, drawHeight: number): number => (2 * Math.tan(fovY / 2)) / Math.max(1, drawHeight);

/** 점들의 줄을 마디마다 사각형으로: 마디 시작·끝, 모서리 (폭 방향, 시작→끝) */
export function wireArrays(wires: readonly (readonly Vec3[])[]): { start: Float32Array; end: Float32Array; corner: Float32Array } {
  const start: number[] = [];
  const end: number[] = [];
  const corner: number[] = [];
  for (const points of wires) {
    for (let i = 0; i + 1 < points.length; i++) {
      for (const [x, y] of QUAD) {
        start.push(...points[i]);
        end.push(...points[i + 1]);
        corner.push(x, y);
      }
    }
  }
  return { start: new Float32Array(start), end: new Float32Array(end), corner: new Float32Array(corner) };
}

/** 사각형 하나의 여섯 모서리 (폭 방향, 시작→끝) */
export const QUAD: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [1, 1],
  [-1, 0],
  [1, 1],
  [-1, 1],
];

/** 구름 속 번쩍임 사각형 (-1~1) */
export const CLOUD_CORNERS = new Float32Array(QUAD.flatMap(([x, y]) => [x, y * 2 - 1]));

/**
 * 번개 하나의 줄기·곁가지 마디를 심과 번짐 두 벌의 사각형으로: 마디 시작·끝, 모서리 (폭 방향, 시작→끝), 줄기 무게 (줄기 1, 곁가지 0), 번짐 (0 심, 1 번짐)
 */
export function boltArrays(strike: LightningStrike): { start: Float32Array; end: Float32Array; corner: Float32Array; weight: Float32Array; glow: Float32Array } {
  const lines = [{ points: strike.bolt, weight: 1 }, ...strike.branches.map((points) => ({ points, weight: 0 }))];
  const start: number[] = [];
  const end: number[] = [];
  const corner: number[] = [];
  const weight: number[] = [];
  const glow: number[] = [];
  for (const g of [1, 0]) {
    for (const line of lines) {
      for (let i = 0; i + 1 < line.points.length; i++) {
        for (const [x, y] of QUAD) {
          start.push(...line.points[i]);
          end.push(...line.points[i + 1]);
          corner.push(x, y);
          weight.push(line.weight);
          glow.push(g);
        }
      }
    }
  }
  return { start: new Float32Array(start), end: new Float32Array(end), corner: new Float32Array(corner), weight: new Float32Array(weight), glow: new Float32Array(glow) };
}

/** 선형 RGB를 화면 출력값(sRGB)으로 */
const srgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export const toSrgb = ([r, g, b]: Vec3): Vec3 => [srgb(r), srgb(g), srgb(b)];

/** 몸통 가운데의 높이. 텔레비전 지오메트리를 이만큼 내려 몸통 가운데가 원점에 오게 한다. */
export const CABINET_CENTER_Y = (TV_CABINET_BOTTOM + 0.5) / 2;
/** 화면 유리 가운데(내린 뒤의 텔레비전 좌표)와 반 폭·반 높이 */
export const SCREEN_CENTER = (() => {
  const { x, y } = TV_SHAPE.screen;
  return [x, y - CABINET_CENTER_Y, tvScreenDepths().glass] as const;
})();
export const SCREEN_HALF = [TV_SHAPE.screen.width / 2, TV_SHAPE.screen.height / 2] as const;
/** 줄을 묶는 자리 (내린 뒤의 텔레비전 좌표): 몸통 윗면 가운데 */
export const STRING_ATTACH = [0, 0.5 - CABINET_CENTER_Y, 0] as const;

/** 텔레비전 줄을 나누는 마디 수 */
export const STRING_SEGMENTS = 24;

/** 줄 띠: x는 폭 방향 -1~1, y는 묶인 곳 0 ~ 하늘 끝 1. 가까운 아래쪽을 촘촘히 나눈다. */
export function stringCorners(): Float32Array {
  const corners: number[] = [];
  for (let i = 0; i < STRING_SEGMENTS; i++) {
    const y0 = (i / STRING_SEGMENTS) ** 2;
    const y1 = ((i + 1) / STRING_SEGMENTS) ** 2;
    corners.push(-1, y0, 1, y0, 1, y1, -1, y0, 1, y1, -1, y1);
  }
  return new Float32Array(corners);
}

/** 화면 앞 빛 번짐 사각형 (-1~1) */
export const GLOW_CORNERS = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);

/** 텔레비전 부품 번호(0 몸통, 1 테·손잡이, 2 조작판, 3 화면)마다의 색 (선형). 3(화면)은 공용 모양의 화면 색이다 */
export const skyTvPartColors = (): Vec3[] => [TUNED.skyTv.bodyColor as Vec3, TUNED.skyTv.trimColor as Vec3, TUNED.skyTv.darkColor as Vec3, TV_SHAPE.screenColor];
