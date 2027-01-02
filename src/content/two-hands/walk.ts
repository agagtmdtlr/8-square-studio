import { clamp, type Vec3 } from '../../lib/math/math';
import { PANEL_AT, PANEL_TILT } from './button';

/** 걷기와, 무엇을 잡고 있을 때 몸과 시선이 머무는 자리 (docs/content/twoHands.md "걷기와 시점"). 미터, 월드. GPU와 DOM에 의존하지 않는다 */

/** 서 있는 눈높이 */
export const EYE_HEIGHT = 1.62;

export const WALK = {
  /** 걷는 빠르기, Shift를 누를 때, 무엇을 잡고 있을 때 (미터/초) */
  speed: 1.3, fast: 2.4, holding: 0.6,
  /** 잡으려는 것이 멀면 다가서는 빠르기 */
  approach: 1.5,
  acceleration: 11,
  /** 조작판에서 몸까지. 더 다가서면 쉬는 손이 판에 박힌다 */
  clear: 0.46,
  /** 조작판에서 이보다 멀리 가지 않는다 */
  room: 3,
} as const;

/** 조작하는 것에서 몸까지의 거리: 손이 편히 닿는 한도, 다가서며 잡을 수 있는 한도. 정면에서 벗어난 각의 한도 */
export const REACH = { near: 0.64, far: 1.1, side: 0.96 } as const;
/** 잡고 있는 것에서 시선이 벗어날 수 있는 각: 옆, 위아래. 옆으로 더 돌리면 뻗은 팔의 어깨 쪽이 화면을 가린다 */
const GAZE = { yaw: 0.6, pitch: 0.45 } as const;

/** 조작판이 바닥에 드리운 네모 */
const BOX = { left: PANEL_AT[0] - 0.36, right: PANEL_AT[0] + 0.345, back: PANEL_AT[2] - 0.08 * Math.cos(PANEL_TILT), front: PANEL_AT[2] + 0.08 * Math.cos(PANEL_TILT) } as const;

/** `at`에서 본 몸의 거리와, 조작판 정면에서 벗어난 각 (+가 오른쪽에 섰을 때) */
export function standing(body: Vec3, at: Vec3): { distance: number; side: number } {
  const [x, z] = [body[0] - at[0], body[2] - at[2]];
  return { distance: Math.hypot(x, z), side: Math.atan2(x, z) };
}

/** 여기 서서 `at`을 잡을 수 있는가 (조금 멀면 다가서며 잡는다) */
export function canReach(body: Vec3, at: Vec3): boolean {
  const { distance, side } = standing(body, at);
  return distance < REACH.far && Math.abs(side) < REACH.side;
}

/** 잡고 있는 `at`이 늘 보이게 시선을 가둔다. `share`는 벗어난 만큼에서 이번에 되돌릴 몫 */
export function keepInSight(yaw: number, pitch: number, eye: Vec3, at: Vec3, share = 1): { yaw: number; pitch: number } {
  const [x, y, z] = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]];
  const off = yaw - Math.atan2(-x, -z);
  const turn = Math.atan2(Math.sin(off), Math.cos(off));
  const up = Math.atan2(y, Math.hypot(x, z));
  return { yaw: yaw + (clamp(turn, -GAZE.yaw, GAZE.yaw) - turn) * share, pitch: pitch + (clamp(pitch, up - GAZE.pitch, up + GAZE.pitch) - pitch) * share };
}

export class Walker {
  /** 눈의 자리 */
  eye: Vec3 = [0, EYE_HEIGHT, 0];
  private vx = 0;
  private vz = 0;

  /** `held`는 잡고 있는 것들의 자리. 잡은 동안은 손이 닿는 데까지만 움직이고, 멀면 다가선다 */
  step(dt: number, yaw: number, forward: number, strafe: number, fast: boolean, held: readonly Vec3[]): void {
    if (dt <= 0) return;
    const size = Math.max(1, Math.hypot(forward, strafe));
    const speed = (held.length ? WALK.holding : fast ? WALK.fast : WALK.speed) / size;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const k = 1 - Math.exp(-WALK.acceleration * dt);
    this.vx += ((strafe * cos - forward * sin) * speed - this.vx) * k;
    this.vz += ((-strafe * sin - forward * cos) * speed - this.vz) * k;
    const from = this.eye;
    let body: Vec3 = [from[0] + this.vx * dt, EYE_HEIGHT, from[2] + this.vz * dt];
    for (const at of held) body = comeWithin(body, at, WALK.approach * dt);
    body = stayInRoom(keepClear(body));
    this.eye = body;
    // 막힌 쪽으로 빠르기가 쌓이지 않게 한다
    const limit = (v: number, moved: number) => (v * moved <= 0 ? 0 : Math.sign(v) * Math.min(Math.abs(v), Math.abs(moved)));
    this.vx = limit(this.vx, (body[0] - from[0]) / dt);
    this.vz = limit(this.vz, (body[2] - from[2]) / dt);
  }
}

/** 손이 닿는 부채꼴 안으로 많아야 `step`만큼 다가선다 */
function comeWithin(body: Vec3, at: Vec3, step: number): Vec3 {
  const { distance, side } = standing(body, at);
  const [d, a] = [Math.min(distance, REACH.near), clamp(side, -REACH.side, REACH.side)];
  // 비스듬히 서면 조작판에 막혀 더 못 다가서니 옆으로 옮겨 선다
  const ahead = Math.max(Math.cos(a) * d, BOX.front + WALK.clear - at[2]);
  const wide = Math.sqrt(Math.max(0, REACH.near ** 2 - ahead ** 2));
  const [x, z] = [at[0] + clamp(Math.sin(a) * d, -wide, wide) - body[0], at[2] + ahead - body[2]];
  const far = Math.hypot(x, z);
  const share = far > step ? step / far : 1;
  return [body[0] + x * share, body[1], body[2] + z * share];
}

/** 조작판 둘레 `WALK.clear` 안으로 들어가지 않는다 */
function keepClear(body: Vec3): Vec3 {
  const [x, z] = [clamp(body[0], BOX.left, BOX.right), clamp(body[2], BOX.back, BOX.front)];
  const [dx, dz] = [body[0] - x, body[2] - z];
  const d = Math.hypot(dx, dz);
  if (d >= WALK.clear) return body;
  if (d < 1e-6) return [body[0], body[1], BOX.front + WALK.clear];
  return [x + (dx / d) * WALK.clear, body[1], z + (dz / d) * WALK.clear];
}

function stayInRoom(body: Vec3): Vec3 {
  const [dx, dz] = [body[0] - PANEL_AT[0], body[2] - PANEL_AT[2]];
  const d = Math.hypot(dx, dz);
  return d <= WALK.room ? body : [PANEL_AT[0] + (dx / d) * WALK.room, body[1], PANEL_AT[2] + (dz / d) * WALK.room];
}
