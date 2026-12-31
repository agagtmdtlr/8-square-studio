import type { BurstEngine, Launch } from './burstPhysics';

/** 쏘는 값 하나를 늘어놓은 수의 개수: 자리 번호와 `Launch`의 값들 */
export const LAUNCH_STRIDE = 12;

export type PhysicsMessage =
  | { type: 'init'; capacity: number; maxRadius: number; obstacles: readonly Float32Array[] }
  | { type: 'step'; turn: number; dt: number; bounce: number; launches: Float32Array };

/** `turn`번째 부탁까지 푼 결과: 바뀐 개체의 번호와 (x, y, z, 반지름) */
export interface PhysicsReply {
  turn: number;
  moving: number;
  ids: Uint32Array;
  bodies: Float32Array;
}

export function unpackLaunch(from: Float32Array, at: number): Launch {
  const [, x, y, z, vx, vy, vz, radius, delay, grow, life, drag] = from.subarray(at, at + LAUNCH_STRIDE);
  return { x, y, z, vx, vy, vz, radius, delay, grow, life, drag };
}

const createWorker = (): Worker => new Worker(new URL('./burstWorker.ts', import.meta.url), { type: 'module' });

/**
 * 충돌을 워커에서 푸는 `BurstEngine` (docs/content/spheres.md "폭발 충돌"). 수만 개가 뒤엉켜 한 걸음이 한 프레임보다 길어져도 화면과 조작은 끊기지 않는다.
 * 부탁은 하나씩만 보낸다: 답이 늦으면 그동안의 시간을 모아 다음에 보낸다. 자리는 한 프레임쯤 늦게 보인다.
 */
export class BurstThread implements BurstEngine {
  private readonly worker: Worker;
  private launches: number[] = [];
  /** 자리마다 쏘라고 보낸 부탁의 번호. 그 전 부탁의 답이 새 개체를 옛 자리로 되돌리지 않게 한다 */
  private readonly launchedAt: Uint32Array;
  private turn = 0;
  private busy = false;
  private reply: PhysicsReply | null = null;
  private pending = 0;
  movingCount = 0;

  constructor(capacity: number, maxRadius: number, obstacles: readonly Float32Array[], start: () => Worker = createWorker) {
    this.launchedAt = new Uint32Array(capacity);
    this.worker = start();
    this.worker.onmessage = ({ data }: MessageEvent<PhysicsReply>) => {
      this.reply = data;
      this.busy = false;
    };
    this.send({ type: 'init', capacity, maxRadius, obstacles });
  }

  private send(message: PhysicsMessage): void {
    this.worker.postMessage(message);
  }

  get moving(): boolean {
    return this.movingCount > 0 || this.busy || this.reply !== null || this.launches.length > 0;
  }

  launch(i: number, from: Launch): void {
    this.launchedAt[i] = this.turn + 1;
    this.launches.push(i, from.x, from.y, from.z, from.vx, from.vy, from.vz, from.radius, from.delay, from.grow, from.life, from.drag);
  }

  advance(dt: number): void {
    if (this.moving) this.pending += dt;
  }

  update(out: Float32Array, bounce: number): void {
    const { reply } = this;
    if (reply) {
      this.reply = null;
      this.movingCount = reply.moving;
      for (let n = 0; n < reply.ids.length; n++) {
        const i = reply.ids[n];
        if (this.launchedAt[i] > reply.turn) continue;
        for (let k = 0; k < 4; k++) out[i * 4 + k] = reply.bodies[n * 4 + k];
      }
    }
    if (this.busy || (this.movingCount === 0 && this.launches.length === 0)) return;
    this.busy = true;
    this.send({ type: 'step', turn: ++this.turn, dt: this.pending, bounce, launches: Float32Array.from(this.launches) });
    this.launches = [];
    this.pending = 0;
  }

  dispose(): void {
    this.worker.terminate();
  }
}
