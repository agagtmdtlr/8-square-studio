import { KIND } from './kinds';
import { Heap, noise, pick, ramp, type V3 } from './heap';
import { WALL } from './layout';

/**
 * 대문의 처마 (docs/content/ripplePond.md "대문 처마"). 한옥의 짜임대로 밑에서부터 도리와 까치발, 둥근 서까래, 서까래 사이의 회벽(앙토),
 * 평고대, 암키와·수키와, 막새를 쌓는다. GPU와 DOM에 의존하지 않는다.
 */
export const EAVE = {
  /** 기왓골의 간격. 막새 그림 한 칸의 폭과 같다 */
  pitch: 0.22,
  /** 수막새 가운데의 높이와 반지름. 높이는 막새 그림의 칸 가운데(간격의 반 칸 배수)에 맞춘다 */
  capY: 2.97,
  capRadius: 0.0738,
  /** 막새의 앞면 */
  front: WALL.maxZ - 0.905,
  /** 기와가 덮는 깊이 */
  deep: 0.86,
} as const;
/** 암막새: 가운데가 처진 띠. 윗변의 높이 (골 가운데에서 `u`만큼 떨어진 자리)와 띠의 폭 */
const dripTop = (u: number) => EAVE.capY - 0.04 + 0.035 * (u / 0.085) ** 2;
const DRIP_TALL = 0.06;
/** 암막새의 가장 낮은 끝: 낙숫물이 여기서 떨어진다 */
export const DRIP_TIP = dripTop(0) - DRIP_TALL;

const Z = WALL.maxZ;
/** 지붕면의 높이. `q`는 담에서 처마 끝까지 0~1 */
const slope = (q: number) => 3.24 - 0.3 * q;
const at = (q: number) => Z - q * EAVE.deep;
const COLUMNS = 15;
const LEFT = -1.65;

type Color = readonly number[];

/** 길을 따라 이어지는 부재. 단면은 모가 둥근 네모(`sharp`가 크면 네모, 2면 동그라미)이고 양 끝을 막는다 */
function member(heap: Heap, path: readonly V3[], wide: number, tall: number, sharp: number, sides: number, color: Color, end: Color): void {
  const last = path.length - 1;
  const sub = 3;
  const seed = pick(path[0][0], path[0][1], path[0][2]) * 50;
  const along = (v: number): V3 => {
    const k = Math.min(last - 1, Math.floor(v * last));
    const t = v * last - k;
    return [0, 1, 2].map((m) => path[k][m] + (path[k + 1][m] - path[k][m]) * t) as V3;
  };
  const ring = (v: number, a: number, shrink: number): { p: V3; n: V3 } => {
    const c = along(v);
    const d0 = along(Math.max(0, v - 0.02));
    const d1 = along(Math.min(1, v + 0.02));
    const l = Math.hypot(d1[0] - d0[0], d1[1] - d0[1], d1[2] - d0[2]);
    const d = [(d1[0] - d0[0]) / l, (d1[1] - d0[1]) / l, (d1[2] - d0[2]) / l];
    // 옆은 늘 눕고, 위는 부재에 직각이다
    const flat = Math.hypot(d[0], d[2]) || 1;
    const side = [d[2] / flat, 0, -d[0] / flat];
    const up = [d[1] * side[2] - d[2] * side[1], d[2] * side[0] - d[0] * side[2], d[0] * side[1] - d[1] * side[0]];
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const r = (Math.abs(ca) ** sharp + Math.abs(sa) ** sharp) ** (-1 / sharp);
    const worn = shrink * (1 + 0.09 * (noise(c[0] * 9 + ca * 1.5 + seed, c[1] * 9 + sa * 1.5, c[2] * 9) - 0.5));
    const x = ca * r * wide * worn;
    const y = sa * r * tall * worn;
    return { p: [0, 1, 2].map((m) => c[m] + side[m] * x + up[m] * y) as V3, n: [0, 1, 2].map((m) => side[m] * ca + up[m] * sa) as V3 };
  };
  heap.net(sides, last * sub, true, (u, v) => {
    const a = u * Math.PI * 2;
    // 햇볕에 바랜 몫이 자리마다 다르다
    const tone = 0.8 + 0.4 * noise(u * 5 + seed, v * 6);
    // 끝의 모는 조금 깎였다
    return { ...ring(v, a, v === 0 || v === 1 ? 0.93 : 1), c: [color[0] * tone, color[1] * tone, color[2] * tone, color[3]] };
  });
  for (const v of [0, 1]) {
    const c = along(v);
    const from = along(v ? 0.95 : 0.05);
    const n: V3 = [c[0] - from[0], c[1] - from[1], c[2] - from[2]];
    heap.net(sides, 2, true, (u, w) => {
      const { p } = ring(v, u * Math.PI * 2, 0.93 * (1 - w));
      // 마구리에는 가운데로 모이는 금이 어둡다
      const crack = 1 - 0.55 * ramp(0.62, 0.8, noise(u * 7 + seed, 3)) * (1 - w * 0.5);
      return { p, n, c: [end[0] * crack, end[1] * crack, end[2] * crack, end[3]] };
    });
  }
}

export interface EaveHeaps {
  readonly stone: Heap;
  readonly wood: Heap;
  readonly wall: Heap;
  /** 막새의 앞면: 제 그림을 입는다 */
  readonly cap: Heap;
}

export function gateEave({ stone, wood, wall, cap }: EaveHeaps): void {
  const TIMBER = [0.25, 0.145, 0.08, KIND.woodZ];
  const CROSS = [0.21, 0.12, 0.066, KIND.woodX];
  const END = [0.42, 0.28, 0.17, KIND.wood];

  // 서까래: 담에서 처마 끝으로 나오며 끝이 조금 가늘다. 골마다 하나씩, 간격과 굵기가 조금씩 다르다
  for (let i = 0; i < COLUMNS; i++) {
    const x = LEFT + (i + 0.5) * EAVE.pitch + 0.012 * (pick(i, 3, 1) - 0.5);
    const r = 0.04 + 0.005 * (pick(i, 5, 1) - 0.5);
    const y = (q: number) => slope(q) - 0.05 - r + 0.006 * (pick(i, 7, 1) - 0.5);
    member(wood, [0, 0.3, 0.6, 0.93].map((q): V3 => [x, y(q), at(q)]), r, r, 2, 18, TIMBER, END);
  }
  // 앙토: 서까래 사이를 메운 흙 위의 회. 서까래에 닿는 데가 도톰하고 오래되어 얼룩졌다
  wall.net(COLUMNS * 8, 16, false, (u, v) => {
    const x = LEFT + 0.005 + u * (COLUMNS * EAVE.pitch - 0.01);
    const q = v * 0.9;
    const near = Math.abs((u * COLUMNS) % 1 - 0.5) * 2;
    const stain = 0.62 + 0.5 * noise(x * 4, q * 5, 2) + 0.25 * (noise(x * 17, q * 15, 4) - 0.5) - 0.22 * ramp(0.35, 0.05, near);
    return { p: [x, slope(q) - 0.052 - 0.014 * (1 - near) ** 2 - 0.006 * noise(x * 11, q * 9), at(q)], n: [0, -1, 0], c: [0.84 * stain, 0.82 * stain, 0.9 * stain, KIND.wall] };
  });
  // 평고대와 그 위의 연함, 박공
  const edge = (q: number, y: number): V3[] => [-1, -0.5, 0, 0.5, 1].map((t): V3 => [t * 1.7, slope(q) + y + 0.006 * t * t, at(q)]);
  member(wood, edge(0.945, -0.046), 0.021, 0.022, 7, 12, CROSS, END);
  member(wood, edge(0.995, -0.055), 0.014, 0.03, 7, 12, CROSS, END);
  for (const s of [-1, 1]) member(wood, [0, 0.35, 0.7, 1.005].map((q): V3 => [s * 1.69, slope(q) - 0.062 - 0.012 * Math.sin(q * 3), at(q)]), 0.017, 0.062, 7, 16, TIMBER, END);

  // 도리: 담 쪽과 처마 쪽 둘. 기둥에서 나온 보와 휜 까치발이 처마 쪽 도리를 받친다
  const purlin = (q: number, r: number) => member(wood, [-1, -0.5, 0, 0.5, 1].map((t): V3 => [t * 1.58, slope(q) - 0.128 - r, at(q)]), r, r, 2, 20, CROSS, END);
  purlin(0.14, 0.055);
  purlin(0.68, 0.05);
  for (const x of [-1.05, 1.05]) {
    const y = slope(0.68) - 0.128 - 0.1 - 0.04;
    member(wood, [Z - 0.05, Z - 0.35, at(0.8)].map((z): V3 => [x, y, z]), 0.045, 0.045, 7, 16, TIMBER, END);
    const foot: V3 = [x, 2.28, Z - 0.2];
    const tip: V3 = [x, y - 0.035, at(0.7)];
    member(
      wood,
      Array.from({ length: 8 }, (_, i): V3 => {
        const t = i / 7;
        // 안으로 휜 활: 아래에서는 곧게 서고 위에서 눕는다
        return [x, foot[1] + (tip[1] - foot[1]) * Math.sin((t * Math.PI) / 2), foot[2] + (tip[2] - foot[2]) * (1 - Math.cos((t * Math.PI) / 2))];
      }),
      0.032,
      0.036,
      7,
      14,
      TIMBER,
      END,
    );
    // 도리와 보 사이의 받침
    member(wood, [-0.13, 0, 0.13].map((d): V3 => [x + d, y + 0.052, at(0.68)]), 0.045, 0.02, 7, 12, CROSS, END);
  }

  // 기와: 켜마다 끝이 도톰하게 꺾여 아래 켜를 덮는다
  const SLATE = [0.17, 0.18, 0.19];
  const ROWS = 5;
  const shade = (i: number, j: number, k: number) => {
    const s = 0.72 + 0.6 * pick(i, j + 2, k);
    const warm = 0.06 * (pick(i, j + 2, k + 5) - 0.5);
    return [SLATE[0] * s * (1 + warm), SLATE[1] * s, SLATE[2] * s * (1 - warm), KIND.tile];
  };
  const STEPS = 7;
  for (let i = 0; i <= COLUMNS; i++) {
    const x = LEFT + i * EAVE.pitch;
    for (let j = 0; j < ROWS; j++) {
      for (const cover of [1, 0]) {
        if (!cover && i === COLUMNS) continue;
        const c = shade(i, j, cover);
        const mid = x + (cover ? 0 : EAVE.pitch / 2) + (j < ROWS - 1 ? 0.006 * (pick(i, j, cover + 3) - 0.5) : 0);
        const sink = 0.005 * (pick(i, j, cover + 7) - 0.5);
        stone.net(cover ? 16 : 10, STEPS, false, (u, v) => {
          const a = Math.PI * u;
          // 마지막 칸은 두께만큼 안으로 꺾인 마구리
          const lip = v === 1 ? 1 : 0;
          const run = Math.min(1, (v * STEPS) / (STEPS - 1));
          const q = Math.min((j + run * 1.06) / ROWS, 1);
          const r = 0.061 + 0.006 * run - lip * 0.013;
          const y = slope(q) + run * 0.014 + sink * (1 - run) + (cover ? Math.sin(a) * r + 0.006 : -Math.sin(a) * 0.035 + 0.012 - lip * 0.012);
          return { p: [mid - Math.cos(a) * (cover ? r : 0.088), y, at(q) + lip * 0.001], n: lip ? [0, 0, -1] : [cover ? -Math.cos(a) * 0.9 : Math.cos(a) * 0.4, 1, -0.3], c };
        });
      }
    }
    // 수막새: 수키와 끝을 막는 둥근 판. 둘레는 기와로, 앞면은 연꽃무늬로
    const tone = 0.85 + 0.3 * pick(i, 1, 9);
    const R = EAVE.capRadius;
    const round = (rows: readonly (readonly [number, number])[], heap: Heap, n: (a: number) => V3, c: Color) =>
      heap.net(40, rows.length - 1, true, (u, v) => {
        const a = u * Math.PI * 2;
        const [r, z] = rows[Math.round(v * (rows.length - 1))];
        return { p: [x + Math.cos(a) * r, EAVE.capY + Math.sin(a) * r, z], n: n(a), c };
      });
    round([[R * 0.9, EAVE.front + 0.045], [R, EAVE.front + 0.04], [R, EAVE.front + 0.004], [R - 0.003, EAVE.front]], stone, (a) => [Math.cos(a), Math.sin(a), 0], [SLATE[0] * tone, SLATE[1] * tone, SLATE[2] * tone, KIND.tile]);
    // 구슬 띠는 높고 꽃밭은 움푹하다
    round([[R - 0.003, EAVE.front], [R * 0.78, EAVE.front], [R * 0.71, EAVE.front + 0.004], [R * 0.4, EAVE.front + 0.004], [0.0005, EAVE.front + 0.002]], cap, () => [0, 0, -1], [0.33 * tone, 0.33 * tone, 0.33 * tone, KIND.tile]);
    if (i === COLUMNS) continue;
    // 암막새: 골 끝에서 아래로 드리운 넝쿨무늬 띠
    const mid = x + EAVE.pitch / 2;
    const hue = 0.85 + 0.3 * pick(i, 2, 9);
    const face = EAVE.front + 0.022;
    const plate = (heap: Heap, z: number, tall: number, n: V3, c: Color) =>
      heap.net(18, 3, false, (u, v) => {
        const d = (u - 0.5) * 0.21;
        return { p: [mid + d, dripTop(d) - v * tall, z], n, c };
      });
    plate(cap, face, DRIP_TALL, [0, 0, -1], [0.33 * hue, 0.33 * hue, 0.33 * hue, KIND.tile]);
    const clay = [SLATE[0] * hue, SLATE[1] * hue, SLATE[2] * hue, KIND.tile];
    plate(stone, face + 0.016, DRIP_TALL, [0, 0, 1], clay);
    for (const v of [0, 1]) {
      stone.net(18, 1, false, (u, w) => {
        const d = (u - 0.5) * 0.21;
        return { p: [mid + d, dripTop(d) - v * DRIP_TALL, face + w * 0.016], n: [0, v ? -1 : 1, 0], c: clay };
      });
    }
  }
  // 용마루: 적새 세 켜를 조금씩 들여 쌓고 둥근 기와를 덮는다
  // 그 밑의 기왓골 사이는 착고로 막는다
  member(stone, [-1.7, 0, 1.7].map((x): V3 => [x, 3.234, Z - 0.05]), 0.088, 0.036, 8, 14, shade(0, 9, 11), shade(0, 9, 11));
  for (let k = 0; k < 3; k++) {
    const half = 0.1 - 0.008 * k;
    for (let i = 0; i < 9; i++) {
      const wide = 3.5 / 9;
      const x = -1.75 + (i + 0.5 + (k % 2) * 0.5) * wide;
      if (x + wide / 2 > 1.76) continue;
      member(stone, [-0.495, 0, 0.495].map((t): V3 => [x + t * wide, 3.262 + k * 0.03, Z - 0.05]), half, 0.0135, 8, 14, shade(i, k, 11), shade(i, k, 11));
    }
  }
  for (let i = 0; i < 8; i++) {
    const wide = 3.52 / 8;
    member(stone, [-0.5, 0, 0.5].map((t): V3 => [-1.76 + (i + 0.5 + t * 1.02) * wide, 3.355 + 0.004 * pick(i, 1, 12), Z - 0.05]), 0.07, 0.055, 2, 18, shade(i, 4, 11), shade(i, 4, 11));
  }
}
