import type { Vec3 } from '../../lib/math/math';

/**
 * 인터뷰 스튜디오의 자리 (docs/content/interviewStudio.md). 바닥이 y = 0, 단위는 미터다.
 * 인물이 원점에 앉아 +Z의 인터뷰어를 본다. 카메라는 모두 +X 쪽에 선다 (180도 선을 넘지 않는다).
 */

/** 의자 밑 가운데 */
export const SUBJECT: Vec3 = [0, 0, 0];
/** 인터뷰어 의자 밑 가운데. 인물이 보는 곳이다 */
export const INTERVIEWER: Vec3 = [-0.12, 0, 1.55];

/** 모델을 재기 전에 쓰는 인물의 크기 (앉은 사람을 어림한 값) */
export const SUBJECT_GUESS = { eye: [0, 1.15, 0.1] as Vec3, head: 0.25, hands: [0, 0.75, 0.3] as Vec3 } as const;

/** 종이 배경: 뒤(z)와 옆(x)을 둥근 모서리로 이어 두른다. 어느 카메라에서도 뒤가 비지 않는다 */
export const PAPER = { back: -2, side: -2.15, right: 2.1, front: 1.95, corner: 1.15, height: 2.75, sweep: 0.5, floor: 0.95 } as const;

/** 서재의 스탠드가 서는 자리와 갓의 위아래. 어느 카메라에서도 머리 뒤에 겹치지 않는다 */
export const FLOOR_LAMP = { x: -1.8, z: -0.86, low: 1.32, high: 1.62 } as const;

/** 배경 뒤의 스튜디오 벽 */
export const ROOM = { back: -3, side: -3.1, right: 5.5, front: 5.5, height: 4.2 } as const;

/** 카메라가 설 수 있는 곳. 배경 종이와 벽에 닿지 않게 한다 */
export const CAMERA_AREA = { minX: PAPER.side + PAPER.floor, minZ: PAPER.back + PAPER.floor, maxX: 5, maxZ: 5 } as const;

/** 옮긴 배경: 인물을 가운데로 `turn`도 돌린 뒤 (x, z)만큼 민다 */
export interface Backdrop {
  readonly x: number;
  readonly z: number;
  readonly turn: number;
}
export const STILL: Backdrop = { x: 0, z: 0, turn: 0 };

/** 배경에 붙은 점이 옮긴 배경에서 가는 자리 */
export function backdropPoint(p: Vec3, { x, z, turn }: Backdrop): Vec3 {
  const [s, c] = [Math.sin((turn * Math.PI) / 180), Math.cos((turn * Math.PI) / 180)];
  return [p[0] * c + p[2] * s + x, p[1], p[2] * c - p[0] * s + z];
}

export type CameraArea = Readonly<Record<keyof typeof CAMERA_AREA, number>>;

/** 배경을 옮기면 카메라가 설 수 있는 곳도 함께 옮겨 간다 */
export const cameraArea = ({ x, z }: Backdrop): CameraArea => ({ ...CAMERA_AREA, minX: CAMERA_AREA.minX + x, minZ: CAMERA_AREA.minZ + z });

/** 종이 한 줄(0~1)의 자리와 안쪽(인물 쪽)을 보는 방향 [x, z, 안쪽 x, 안쪽 z] */
export function paperLine(t: number): readonly [x: number, z: number, nx: number, nz: number] {
  const { back, side, right, front, corner } = PAPER;
  const along = right - (side + corner);
  const arc = (Math.PI / 2) * corner;
  const down = front - (back + corner);
  const at = t * (along + arc + down);
  if (at <= along) return [right - at, back, 0, 1];
  if (at >= along + arc) return [side, back + corner + (at - along - arc), 1, 0];
  const a = (at - along) / corner;
  return [side + corner - Math.sin(a) * corner, back + corner - Math.cos(a) * corner, Math.sin(a), Math.cos(a)];
}

/** 시선이 닿는 곳이 종이 위인가 (세로로 선 곳만 본다). `eye`에서 `ray` 쪽 */
export function hitsPaper(eye: Vec3, ray: Vec3): boolean {
  for (let i = 0; i < 160; i++) {
    const [ax, az] = paperLine(i / 160);
    const [bx, bz] = paperLine((i + 1) / 160);
    const [ex, ez] = [bx - ax, bz - az];
    const d = ray[0] * ez - ray[2] * ex;
    if (Math.abs(d) < 1e-9) continue;
    const s = ((ax - eye[0]) * ez - (az - eye[2]) * ex) / d;
    const u = ((ax - eye[0]) * ray[2] - (az - eye[2]) * ray[0]) / d;
    if (s <= 0 || u < 0 || u > 1) continue;
    const y = eye[1] + ray[1] * s;
    return y < PAPER.height;
  }
  return false;
}
