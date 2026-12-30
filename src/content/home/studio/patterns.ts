/**
 * 첫 화면의 8×8 입체 격자 패턴 (GPU 없이 계산해 테스트한다). 칸 (i, j)가 시각 t(초)에 어떤 모양·높이·회전·크기·색인지 돌려준다.
 * 마우스 자리(`pointer`, 격자 좌표 0~8)에 가까울수록 더 솟는다.
 */
export const GRID = 8;

export type Shape = 'box' | 'sphere' | 'cylinder';
export type PatternId = 'wave' | 'twist' | 'bounce';
export const PATTERN_IDS: readonly PatternId[] = ['wave', 'twist', 'bounce'];
export const PATTERN_NAMES: Readonly<Record<PatternId, string>> = { wave: 'Wave', twist: 'Twist', bounce: 'Bounce' };

export interface Cell {
  readonly shape: Shape;
  /** 바닥 위 높이 (몸 중심, 칸 한 변 = 1 기준) */
  readonly y: number;
  /** 세로축 회전 (라디안) */
  readonly spin: number;
  /** 가로세로 크기와 높이 크기 */
  readonly size: number;
  readonly tall: number;
  /** 팔레트 번호 (0 ~ PALETTE.length - 1) */
  readonly color: number;
}

/** 팔레트: 테라코타, 옥색, 크림, 분홍, 금 (sRGB) */
export const PALETTE: readonly (readonly [number, number, number])[] = [
  [0.77, 0.45, 0.35],
  [0.56, 0.71, 0.6],
  [0.93, 0.89, 0.8],
  [0.91, 0.62, 0.66],
  [0.86, 0.68, 0.3],
];

export interface Pointer {
  /** 격자 좌표 (칸 중심은 0.5 단위), 없으면 null */
  readonly x: number;
  readonly z: number;
  /** 0~1: 마우스가 올라와 있는 정도 */
  readonly strength: number;
}

const smooth = (x: number): number => x * x * (3 - 2 * x);

/** 마우스가 칸에 주는 솟음 (0~1) */
export function pointerLift(i: number, j: number, pointer: Pointer | null): number {
  if (!pointer) return 0;
  const d = Math.hypot(i + 0.5 - pointer.x, j + 0.5 - pointer.z);
  return smooth(Math.max(0, 1 - d / 3)) * pointer.strength;
}

export function cellAt(pattern: PatternId, i: number, j: number, t: number, pointer: Pointer | null = null): Cell {
  const lift = pointerLift(i, j, pointer);
  const cx = i - (GRID - 1) / 2;
  const cz = j - (GRID - 1) / 2;
  const r = Math.hypot(cx, cz);
  if (pattern === 'wave') {
    // 가운데서 퍼지는 물결: 높이가 높이 솟은 기둥으로 보인다
    const w = Math.sin(r * 0.95 - t * 1.6) * 0.5 + 0.5;
    const tall = 0.45 + w * 1.1 + lift * 1.0;
    return { shape: 'box', y: tall / 2, spin: 0, size: 0.86, tall, color: (Math.floor(r * 0.9 - t * 0.7) % 5 + 5) % 5 };
  }
  if (pattern === 'twist') {
    // 대각선으로 번지는 비틀림: 정육면체가 돌고 숨 쉰다
    const phase = (i + j) * 0.5 - t * 1.2;
    const spin = Math.sin(phase) * 0.9 + lift * 1.4;
    const size = 0.62 + (Math.cos(phase) * 0.5 + 0.5) * 0.3;
    return { shape: 'box', y: size / 2 + lift * 0.4, spin, size, tall: size, color: (i + j) % 5 };
  }
  // bounce: 바둑판에 구와 원통이 번갈아 있고 대각선 물결로 통통 튄다
  const hop = Math.max(0, Math.sin((i + j) * 0.55 - t * 2.2));
  const isSphere = (i + j) % 2 === 0;
  const size = isSphere ? 0.82 : 0.78;
  const tall = isSphere ? size : 0.9;
  return { shape: isSphere ? 'sphere' : 'cylinder', y: tall / 2 + hop * 0.9 + lift * 0.8, spin: t * 0.6 + i, size, tall, color: (i * 2 + j) % 5 };
}
