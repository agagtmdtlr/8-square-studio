import { quatFromAxisAngle, quatMultiply, quatNlerp, quatNormalize, QUAT_IDENTITY, type Quat } from '../../lib/math/math';

/**
 * 샘플 돌려 보기의 GPU·DOM 없는 계산 (docs/content/materials.md "돌려 보기"): 끌면 샘플이 제자리에서 돌고, 놓으면 도는 힘으로 조금 더 돌다 멈춰
 * 잠시 그 각도로 있다가 처음 자세로 돌아온다. 카메라는 늘 정면이라 끈 방향의 축은 월드 축이다. 포인터는 `sampleControls.ts`, 그리는 쪽은 `graphics/gpu/materialsGpuScene.ts`.
 */

export const TURN = {
  /** 끈 픽셀마다 도는 각 (라디안). 반 바퀴에 260 CSS 픽셀쯤 */
  sensitivity: 0.012,
  /** 놓은 뒤 도는 힘이 줄어드는 빠르기 (1/초) */
  friction: 3.2,
  /** 놓는 순간 도는 빠르기의 한도 (라디안/초) */
  maxSpin: 9,
  /** 놓은 뒤 그 각도로 머무는 시간 (초) */
  hold: 6,
  /** 처음 자세로 돌아오는 시간 (초) */
  back: 1.1,
  /** 함께 돌릴 때 샘플이 같은 각도로 모이는 빠르기 (1/초) */
  gather: 14,
  /** 잡은 샘플이 커지는 배율과 빠르기 (1/초) */
  grow: 1.2,
  growRate: 12,
} as const;

/** 끈 양(CSS 픽셀, 아래가 +y)만큼의 회전: 가로는 위아래 축, 세로는 좌우 축 */
export function dragRotation(dx: number, dy: number): Quat {
  const yaw = quatFromAxisAngle([0, 1, 0], dx * TURN.sensitivity);
  const pitch = quatFromAxisAngle([1, 0, 0], dy * TURN.sensitivity);
  return quatMultiply(pitch, yaw);
}

type Phase = 'idle' | 'held' | 'rest' | 'back';

/** 잡고 놓는 각도 하나. 샘플마다 하나, 아홉이 함께 도는 각도에 하나 */
class Turn {
  phase: Phase = 'idle';
  pose: Quat = QUAT_IDENTITY;
  private spinX = 0;
  private spinY = 0;
  private clock = 0;
  private from: Quat = QUAT_IDENTITY;

  grab(pose: Quat): void {
    this.phase = 'held';
    this.pose = pose;
    this.spinX = this.spinY = 0;
  }

  drag(dx: number, dy: number): void {
    this.pose = quatNormalize(quatMultiply(dragRotation(dx, dy), this.pose));
  }

  /** 놓는다. `vx`·`vy`는 놓는 순간 끌던 빠르기 (CSS 픽셀/초) */
  release(vx: number, vy: number): void {
    if (this.phase !== 'held') return;
    const speed = Math.hypot(vx, vy);
    const limit = speed > 0 ? Math.min(1, TURN.maxSpin / (speed * TURN.sensitivity)) : 0;
    this.spinX = vx * limit;
    this.spinY = vy * limit;
    this.phase = 'rest';
    this.clock = 0;
  }

  home(): void {
    if (this.phase === 'idle' || this.phase === 'back') return;
    this.phase = 'back';
    this.from = this.pose;
    this.clock = 0;
  }

  /** `seconds`만큼 지난 자세. `idle`은 가만히 둘 때의 자세 */
  advance(seconds: number, idle: Quat): Quat {
    this.clock += seconds;
    if (this.phase === 'rest') {
      // 줄어드는 빠르기를 걸음 길이에 상관없이 더한다
      const travel = (1 - Math.exp(-TURN.friction * seconds)) / TURN.friction;
      this.drag(this.spinX * travel, this.spinY * travel);
      const keep = Math.exp(-TURN.friction * seconds);
      this.spinX *= keep;
      this.spinY *= keep;
      if (this.clock >= TURN.hold) this.home();
    } else if (this.phase === 'back') {
      const t = Math.min(1, this.clock / TURN.back);
      this.pose = quatNlerp(this.from, idle, t * t * (3 - 2 * t));
      if (t >= 1) this.phase = 'idle';
    } else if (this.phase === 'idle') {
      this.pose = idle;
    }
    return this.pose;
  }
}

interface Sample {
  readonly turn: Turn;
  /** 함께 도는 각도를 따라간다 */
  together: boolean;
  pose: Quat;
  size: number;
}

/** 샘플 여럿의 돌려 보기. 하나만 잡거나(`grab(번호)`) 모두 함께 잡는다(`grab(null)`) */
export class SampleTurns {
  private readonly samples: Sample[];
  /** 모두가 함께 도는 각도 */
  private readonly group = new Turn();
  /** 지금 잡은 것: 샘플 번호, 모두면 'all', 없으면 null */
  private held: number | 'all' | null = null;

  constructor(count: number) {
    this.samples = Array.from({ length: count }, () => ({ turn: new Turn(), together: false, pose: QUAT_IDENTITY, size: 1 }));
  }

  /** 샘플 `index`를 잡는다. null이면 모두 같은 각도(처음에는 정면)로 모아 함께 잡는다 */
  grab(index: number | null): void {
    if (index === null) {
      this.group.grab(this.group.phase === 'idle' ? QUAT_IDENTITY : this.group.pose);
      for (const sample of this.samples) sample.together = true;
      this.held = 'all';
      return;
    }
    const sample = this.samples[index];
    sample.together = false;
    sample.turn.grab(sample.pose);
    this.held = index;
  }

  drag(dx: number, dy: number): void {
    this.heldTurn()?.drag(dx, dy);
  }

  release(vx = 0, vy = 0): void {
    this.heldTurn()?.release(vx, vy);
    this.held = null;
  }

  /** 기다리지 않고 처음 자세로: 샘플 하나, null이면 모두 */
  home(index: number | null): void {
    this.samples.forEach((sample, i) => {
      if (index === null || index === i) this.leaveGroup(sample);
      if (index === null || index === i) sample.turn.home();
    });
    if (index === null) this.group.phase = 'idle';
  }

  /** `seconds`만큼 보낸다. `idle(i)`는 샘플 `i`를 가만히 둘 때의 자세 */
  advance(seconds: number, idle: (index: number) => Quat): void {
    const wasBack = this.group.phase;
    this.group.advance(seconds, QUAT_IDENTITY);
    // 함께 머물다 돌아갈 때는 저마다 제 자세로 돌아간다
    if (wasBack === 'rest' && this.group.phase === 'back') {
      for (const sample of this.samples) if (sample.together) (this.leaveGroup(sample), sample.turn.home());
      this.group.phase = 'idle';
    }
    const gather = 1 - Math.exp(-TURN.gather * seconds);
    const grow = 1 - Math.exp(-TURN.growRate * seconds);
    this.samples.forEach((sample, i) => {
      sample.pose = sample.together ? quatNlerp(sample.pose, this.group.pose, gather) : sample.turn.advance(seconds, idle(i));
      sample.size += ((this.held === i ? TURN.grow : 1) - sample.size) * grow;
    });
  }

  pose(index: number): Quat {
    return this.samples[index].pose;
  }

  /** 잡은 샘플은 조금 커진다 */
  size(index: number): number {
    return this.samples[index].size;
  }

  /** 함께 돌던 샘플을 지금 자세 그대로 홀로 세운다 */
  private leaveGroup(sample: Sample): void {
    if (!sample.together) return;
    sample.together = false;
    sample.turn.grab(sample.pose);
  }

  private heldTurn(): Turn | null {
    if (this.held === null) return null;
    return this.held === 'all' ? this.group : this.samples[this.held].turn;
  }
}
