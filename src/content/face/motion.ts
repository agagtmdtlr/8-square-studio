import type { Vec3 } from '../../lib/math/math';

/**
 * 얼굴의 움직임 (docs/content/face.md "움직임"): 시선, 고개, 깜빡임, 숨, 잡아당긴 살. GPU와 DOM에 의존하지 않는다.
 * 각은 라디안이고 +yaw는 화면 오른쪽, +pitch는 위쪽이다.
 */

export interface MotionLook {
  readonly headYaw: number;
  readonly headPitch: number;
  readonly headSpeed: number;
  readonly gazeRange: number;
  readonly blinkEvery: number;
  readonly pullStiffness: number;
  readonly pullDamping: number;
  readonly pullLimit: number;
}

/** 눈이 고개보다 더 돌 수 있는 끝 */
const EYE_YAW = 0.42;
const EYE_PITCH = 0.22;
/** 깜빡임 하나의 길이 (초) */
const BLINK_SECONDS = 0.26;
/** 가리키는 자리가 이만큼 멈춰 있으면 스스로 두리번거린다 */
const IDLE_SECONDS = 4;

const clamp = (v: number, limit: number): number => Math.min(limit, Math.max(-limit, v));

/** 목을 가운데로 돌리는 행렬 (줄 차례 3×3): 좌우 다음 위아래 */
export function headMatrix(yaw: number, pitch: number, roll: number): number[] {
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
  // Ry(yaw) · Rx(-pitch) · Rz(roll)
  return [cy * cr - sy * sp * sr, -cy * sr - sy * sp * cr, sy * cp, cp * sr, cp * cr, sp, -sy * cr - cy * sp * sr, sy * sr - cy * sp * cr, cy * cp];
}

export class FaceMotion {
  time = 0;
  yaw = 0;
  pitch = 0;
  roll = 0;
  /** 고개에 대한 눈의 각 */
  eyeYaw = 0;
  eyePitch = 0;
  /** 0 뜸 ~ 1 감음 */
  blink = 0;
  /** 살을 잡은 자리 (움직이지 않은 모양 기준)와 끌린 만큼 */
  grab: Vec3 = [0, 0, 0];
  readonly pull: [number, number, number] = [0, 0, 0];
  /** 잡고 있는 동안 끌 만큼. 놓으면 `null` */
  hold: Vec3 | null = null;
  private readonly pullSpeed: [number, number, number] = [0, 0, 0];
  private yawSpeed = 0;
  private pitchSpeed = 0;
  private look = { x: 0, y: 0 };
  private still = 0;
  private wander = { x: 0, y: 0, until: 0 };
  private blinkAt = 1.6;
  private blinkTime = -1;

  constructor(private readonly random: () => number = Math.random) {}

  /** 바라볼 곳 (화면 -1~1) */
  lookAt(x: number, y: number): void {
    if (Math.hypot(x - this.look.x, y - this.look.y) > 0.004) this.still = 0;
    this.look = { x: clamp(x, 1), y: clamp(y, 1) };
  }

  blinkNow(): void {
    if (this.blinkTime < 0) this.blinkTime = 0;
  }

  /** 살을 잡는다. `grab`은 움직이지 않은 모양의 자리 */
  take(grab: Vec3): void {
    this.grab = grab;
    this.hold = [0, 0, 0];
  }

  release(): void {
    if (!this.hold) return;
    this.hold = null;
    this.blinkNow();
  }

  step(dt: number, look: MotionLook): void {
    this.time += dt;
    this.still += dt;
    let { x, y } = this.look;
    if (this.still > IDLE_SECONDS && !this.hold) {
      if (this.time > this.wander.until) {
        this.wander = { x: (this.random() - 0.5) * 0.9, y: (this.random() - 0.5) * 0.4, until: this.time + 0.8 + this.random() * 2.4 };
      }
      ({ x, y } = this.wander);
    }
    // 고개는 무겁게 따라가고 (임계 감쇠), 눈은 먼저 간다
    const w = look.headSpeed;
    this.yawSpeed += (w * w * (x * look.headYaw - this.yaw) - 2 * w * this.yawSpeed) * dt;
    this.pitchSpeed += (w * w * (y * look.headPitch - this.pitch) - 2 * w * this.pitchSpeed) * dt;
    this.yaw += this.yawSpeed * dt;
    this.pitch += this.pitchSpeed * dt;
    this.roll = -this.yaw * 0.12 + Math.sin(this.time * 0.43) * 0.006;
    const quick = 1 - Math.exp(-dt * 26);
    this.eyeYaw += (clamp(x * look.gazeRange - this.yaw, EYE_YAW) - this.eyeYaw) * quick;
    this.eyePitch += (clamp(y * look.gazeRange * 0.6 - this.pitch, EYE_PITCH) - this.eyePitch) * quick;
    this.stepBlink(dt, look);
    this.stepPull(dt, look);
  }

  private stepBlink(dt: number, look: MotionLook): void {
    if (this.blinkTime < 0 && this.time > this.blinkAt) this.blinkTime = 0;
    if (this.blinkTime < 0) return;
    this.blinkTime += dt;
    const t = this.blinkTime / BLINK_SECONDS;
    // 감을 때 빠르고 뜰 때 느리다
    this.blink = t >= 1 ? 0 : t < 0.35 ? Math.sin((t / 0.35) * (Math.PI / 2)) : Math.cos(((t - 0.35) / 0.65) * (Math.PI / 2)) ** 1.5;
    if (t >= 1) {
      this.blinkTime = -1;
      this.blinkAt = this.time + look.blinkEvery * (0.4 + this.random() * 1.2);
    }
  }

  private stepPull(dt: number, look: MotionLook): void {
    const goal = this.hold ?? [0, 0, 0];
    const far = Math.hypot(...goal);
    // 멀리 끌수록 덜 따라온다
    const give = far > 0 ? (look.pullLimit * Math.tanh(far / look.pullLimit)) / far : 0;
    const damping = this.hold ? 2 * Math.sqrt(look.pullStiffness) : look.pullDamping;
    for (let c = 0; c < 3; c++) {
      this.pullSpeed[c] += (look.pullStiffness * (goal[c] * give - this.pull[c]) - damping * this.pullSpeed[c]) * dt;
      this.pull[c] += this.pullSpeed[c] * dt;
    }
  }
}
