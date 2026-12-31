import { BurstPhysics } from './burstPhysics';
import { LAUNCH_STRIDE, unpackLaunch, type PhysicsMessage, type PhysicsReply } from './burstThread';

/**
 * 폭발 충돌을 푸는 워커 (docs/content/spheres.md "폭발 충돌"). 부탁 하나에 답 하나를 보낸다. 부르는 쪽은 `burstThread.ts`다.
 */

/** 한 번에 쓰는 시간 (밀리초). 넘으면 남은 걸음을 버려, 드문드문 튀는 대신 천천히 퍼진다 */
const BUDGET = 10;

let physics: BurstPhysics | null = null;
let out = new Float32Array(0);

self.onmessage = ({ data }: MessageEvent<PhysicsMessage>) => {
  if (data.type === 'init') {
    physics = new BurstPhysics(data.capacity, data.maxRadius, data.obstacles);
    out = new Float32Array(data.capacity * 4);
    return;
  }
  if (!physics) return;
  for (let at = 0; at < data.launches.length; at += LAUNCH_STRIDE) physics.launch(data.launches[at], unpackLaunch(data.launches, at));
  physics.advance(data.dt);
  physics.update(out, data.bounce, BUDGET);
  const ids = physics.written.slice(0, physics.writtenCount);
  const bodies = new Float32Array(ids.length * 4);
  for (let n = 0; n < ids.length; n++) bodies.set(out.subarray(ids[n] * 4, ids[n] * 4 + 4), n * 4);
  const reply: PhysicsReply = { turn: data.turn, moving: physics.movingCount, ids, bodies };
  self.postMessage(reply, { transfer: [ids.buffer, bodies.buffer] });
};
