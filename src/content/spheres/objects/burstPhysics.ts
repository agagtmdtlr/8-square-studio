import { MovingGrid, RestGrid } from './bodyGrid';

/** 충돌을 푸는 간격 (초). 그 사이 프레임은 지난 자리와 섞어 그린다 */
const STEP = 1 / 60;
/** 한 프레임에 푸는 가장 많은 걸음. 넘치면 버린다 (느린 컴퓨터에서는 멈칫하지 않고 천천히 퍼진다) */
const MAX_STEPS = 3;
/** 한 걸음에 겹침을 푸는 횟수 */
const ITERATIONS = 5;
/** 반지름 합의 이 몫만큼 떨어진 것까지 미리 짝을 짓는다. 겹침을 푸는 동안 새로 닿는 짝을 놓치지 않게 한다 */
const MARGIN = 0.08;
/** 이보다 느리고 덜 밀리면(단위/초) 조용한 것으로 치고, 이만큼 이어지면 재운다 */
const CALM_SPEED = 0.35;
const CALM_STEPS = 6;
/** 멈춘 개체를 깨우는 부딪히는 빠르기 (단위/초)와 겹친 깊이 (작은 쪽 반지름의 몫) */
const WAKE_SPEED = 0.6;
const WAKE_DEPTH = 0.04;

/** 개체 하나를 쏘는 값 */
export interface Launch {
  /** 태어나는 자리와 그때의 빠르기 */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** 다 자란 반지름 */
  radius: number;
  /** 태어날 때까지, 다 자랄 때까지, 늦어도 멈출 때까지 (초. 자람은 태어난 뒤부터, 멈춤은 쏜 때부터 센다) */
  delay: number;
  grow: number;
  life: number;
  /** 빠르기가 잦아드는 세기 (1/초). 부딪히지 않으면 처음 빠르기 ÷ 이 값만큼 간다 */
  drag: number;
}

/** 폭발 개체를 움직이는 것. 같은 스레드에서 풀거나(`BurstPhysics`) 워커에 맡긴다(`burstThread.ts`) */
export interface BurstEngine {
  readonly moving: boolean;
  readonly movingCount: number;
  launch(i: number, from: Launch): void;
  advance(dt: number): void;
  update(out: Float32Array, bounce: number): void;
  dispose(): void;
}

/**
 * 폭발 개체의 충돌 (docs/content/spheres.md "폭발 충돌"). 개체를 감싸는 구로 보고, 부딪히면 무게(반지름 세제곱)대로 튕기고 겹치면 밀어낸다.
 * 멈춘 개체는 재워 값을 들이지 않다가 부딪히면 깨운다. 깨어난 개체는 깨운 폭발과 함께 멈추므로 언젠가 모두 멈춘다.
 * `obstacles`(들판의 개체)는 움직이지 않는 장애물이다. GPU와 DOM에 의존하지 않는다.
 */
export class BurstPhysics implements BurstEngine {
  /** 개체마다 (x, y, z, 지금 반지름). 뒤쪽은 장애물이다 */
  private readonly body: Float32Array;
  /** 지난 걸음의 값. 사이 프레임을 섞는 데 쓴다 */
  private readonly last: Float32Array;
  private readonly velocity: Float32Array;
  /** 무게의 역수. 장애물은 0 */
  private readonly inverseMass: Float32Array;
  private readonly radius: Float32Array;
  private readonly birth: Float32Array;
  private readonly grow: Float32Array;
  private readonly drag: Float32Array;
  /** 늦어도 멈추는 시각 */
  private readonly deadline: Float64Array;
  private readonly awake: Uint8Array;
  private readonly calm: Uint8Array;
  /** 멈춘 개체와 장애물 / 움직이는 개체 */
  private readonly rest: RestGrid;
  private readonly traffic: MovingGrid;
  private readonly found = new Int32Array(8192);
  /** 움직이는 개체의 번호 */
  private readonly active: Uint32Array;
  private activeCount = 0;
  /** 지난 `update`가 `out`에 쓴 개체 번호 (앞 `writtenCount`개) */
  readonly written: Uint32Array;
  writtenCount = 0;
  private readonly listed: Uint8Array;
  private pairs = new Int32Array(1 << 15);
  private pairCount = 0;
  private clock = 0;
  private pending = 0;

  constructor(
    private readonly capacity: number,
    maxRadius: number,
    obstacles: readonly Float32Array[] = [],
  ) {
    const still = obstacles.reduce((sum, bounds) => sum + bounds.length / 4, 0);
    this.body = new Float32Array((capacity + still) * 4);
    this.inverseMass = new Float32Array(capacity + still);
    this.last = new Float32Array(capacity * 4);
    this.velocity = new Float32Array(capacity * 3);
    this.radius = new Float32Array(capacity);
    this.birth = new Float32Array(capacity);
    this.grow = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.deadline = new Float64Array(capacity);
    this.awake = new Uint8Array(capacity);
    this.calm = new Uint8Array(capacity);
    this.listed = new Uint8Array(capacity);
    this.active = new Uint32Array(capacity);
    // 한 번에 잠들어 빠지는 것(걸음마다)과 끝까지 움직이는 것이 모두 든다
    this.written = new Uint32Array(capacity * (MAX_STEPS + 1));
    let largest = maxRadius;
    let at = capacity * 4;
    for (const bounds of obstacles) {
      this.body.set(bounds, at);
      at += bounds.length;
      for (let k = 3; k < bounds.length; k += 4) largest = Math.max(largest, bounds[k]);
    }
    this.rest = new RestGrid(capacity + still, largest);
    this.traffic = new MovingGrid(capacity, largest);
    for (let i = capacity; i < capacity + still; i++) this.settleAt(i);
  }

  /** 움직이는 개체가 있는가 */
  get moving(): boolean {
    return this.activeCount > 0;
  }

  /** 움직이는 개체 수 */
  get movingCount(): number {
    return this.activeCount;
  }

  /** 자리 `i`의 개체를 새로 쏜다. 그 자리에 있던 개체는 사라진다 */
  launch(i: number, from: Launch): void {
    const at = i * 4;
    this.body[at] = this.last[at] = from.x;
    this.body[at + 1] = this.last[at + 1] = from.y;
    this.body[at + 2] = this.last[at + 2] = from.z;
    this.body[at + 3] = this.last[at + 3] = 0;
    this.velocity[i * 3] = from.vx;
    this.velocity[i * 3 + 1] = from.vy;
    this.velocity[i * 3 + 2] = from.vz;
    this.radius[i] = from.radius;
    this.inverseMass[i] = 1 / (from.radius * from.radius * from.radius);
    this.birth[i] = this.clock + from.delay;
    this.grow[i] = Math.max(1e-3, from.grow);
    this.drag[i] = from.drag;
    this.deadline[i] = this.clock + from.life;
    this.wakeUp(i);
  }

  /** 멈춘 개체로 격자에 둔다 */
  private settleAt(i: number): void {
    const at = i * 4;
    this.rest.add(i, this.body[at], this.body[at + 1], this.body[at + 2]);
  }

  private wakeUp(i: number): void {
    this.rest.remove(i);
    this.awake[i] = 1;
    this.calm[i] = 0;
    if (this.listed[i]) return;
    this.listed[i] = 1;
    this.active[this.activeCount++] = i;
  }

  /** 시간을 `dt`초 보낸다. 충돌은 `update`가 푼다 */
  advance(dt: number): void {
    if (this.activeCount > 0) this.pending += dt;
  }

  /**
   * 밀린 시간만큼 풀고, 움직이는 개체의 자리와 크기를 `out`(개체마다 x, y, z, 반지름)에 쓴다. 프레임마다 한 번 부른다
   * @param bounce 부딪힌 뒤 되튀는 몫 (0~1)
   * @param budget 이만큼(밀리초) 썼으면 남은 걸음을 버린다. 적어도 한 걸음은 푼다
   */
  update(out: Float32Array, bounce: number, budget = Infinity): void {
    const started = performance.now();
    let steps = 0;
    this.writtenCount = 0;
    while (this.pending >= STEP - 1e-9 && steps < MAX_STEPS && (steps === 0 || performance.now() - started < budget)) {
      this.pending = Math.max(0, this.pending - STEP);
      this.step(out, bounce);
      steps++;
    }
    this.pending = this.activeCount > 0 ? Math.min(this.pending, STEP) : 0;
    const mix = this.pending / STEP;
    const { body, last, active } = this;
    for (let n = 0; n < this.activeCount; n++) {
      const at = active[n] * 4;
      this.written[this.writtenCount++] = active[n];
      for (let k = at; k < at + 4; k++) out[k] = last[k] + (body[k] - last[k]) * mix;
    }
  }

  dispose(): void {}

  private step(out: Float32Array, bounce: number): void {
    this.clock += STEP;
    this.retire(out);
    this.move();
    this.findPairs();
    this.bounceApart(bounce);
    this.pushApart();
    this.settle();
  }

  /** 지난 걸음에 잠든 개체를 목록에서 빼고 마지막 자리를 쓴다 */
  private retire(out: Float32Array): void {
    const { active, body } = this;
    let kept = 0;
    for (let n = 0; n < this.activeCount; n++) {
      const i = active[n];
      if (this.awake[i]) {
        active[kept++] = i;
        continue;
      }
      this.listed[i] = 0;
      this.written[this.writtenCount++] = i;
      for (let k = i * 4; k < i * 4 + 4; k++) out[k] = body[k];
    }
    this.activeCount = kept;
  }

  /** 빠르기대로 옮기고 크기를 키운다 */
  private move(): void {
    const { active, body, last, velocity, clock } = this;
    for (let n = 0; n < this.activeCount; n++) {
      const i = active[n];
      const at = i * 4;
      const v = i * 3;
      for (let k = 0; k < 4; k++) last[at + k] = body[at + k];
      const age = clock - this.birth[i];
      if (age <= 0) continue;
      const g = Math.min(1, age / this.grow[i]);
      body[at + 3] = this.radius[i] * g * g * (3 - 2 * g);
      // 한 걸음 동안 잦아드는 빠르기를 적분한 거리. 부딪히지 않으면 걸음 크기와 상관없이 처음 빠르기 ÷ drag만큼 간다
      const keep = Math.exp(-this.drag[i] * STEP);
      const reach = (1 - keep) / this.drag[i];
      for (let k = 0; k < 3; k++) {
        body[at + k] += velocity[v + k] * reach;
        velocity[v + k] *= keep;
      }
    }
  }

  /** 닿았거나 곧 닿을 짝을 모은다. 앞쪽은 늘 움직이는 개체이고, 움직이는 것끼리는 한 번만 센다 */
  private findPairs(): void {
    const { body, found, rest, traffic } = this;
    this.pairCount = 0;
    traffic.build(body, this.active, this.activeCount);
    const { sorted, ids } = traffic;
    for (let slot = 0; slot < traffic.count; slot++) {
      const i = ids[slot];
      const near = traffic.pairsOf(slot, MARGIN, found);
      for (let m = 0; m < near; m++) this.addPair(i, ids[found[m]]);
      const x = sorted[slot * 4];
      const y = sorted[slot * 4 + 1];
      const z = sorted[slot * 4 + 2];
      const r = sorted[slot * 4 + 3];
      const still = rest.query(x, y, z, r * (1 + MARGIN), found);
      for (let m = 0; m < still; m++) {
        const at = found[m] * 4;
        const dx = body[at] - x;
        const dy = body[at + 1] - y;
        const dz = body[at + 2] - z;
        const touch = (r + body[at + 3]) * (1 + MARGIN);
        if (dx * dx + dy * dy + dz * dz < touch * touch) this.addPair(i, found[m]);
      }
    }
  }

  private addPair(i: number, j: number): void {
    if (this.pairCount * 2 === this.pairs.length) {
      const grown = new Int32Array(this.pairs.length * 2);
      grown.set(this.pairs);
      this.pairs = grown;
    }
    this.pairs[this.pairCount * 2] = i;
    this.pairs[this.pairCount * 2 + 1] = j;
    this.pairCount++;
  }

  /** 닿은 짝이 다가가고 있으면 무게대로 튕긴다. 세게 부딪히거나 깊이 겹친 멈춘 개체를 깨운다 */
  private bounceApart(bounce: number): void {
    const { pairs, body, velocity, inverseMass, awake, capacity, deadline } = this;
    for (let p = 0; p < this.pairCount; p++) {
      const i = pairs[p * 2];
      const j = pairs[p * 2 + 1];
      const a = i * 4;
      const b = j * 4;
      const dx = body[b] - body[a];
      const dy = body[b + 1] - body[a + 1];
      const dz = body[b + 2] - body[a + 2];
      const touch = body[a + 3] + body[b + 3];
      const square = dx * dx + dy * dy + dz * dz;
      if (square >= touch * touch || square < 1e-12) continue;
      const distance = Math.sqrt(square);
      const nx = dx / distance;
      const ny = dy / distance;
      const nz = dz / distance;
      const free = j < capacity;
      const vi = i * 3;
      const vj = j * 3;
      let closing = velocity[vi] * nx + velocity[vi + 1] * ny + velocity[vi + 2] * nz;
      if (free) closing -= velocity[vj] * nx + velocity[vj + 1] * ny + velocity[vj + 2] * nz;
      if (free && awake[j] === 0) {
        if (closing < WAKE_SPEED && touch - distance < WAKE_DEPTH * Math.min(body[a + 3], body[b + 3])) continue;
        deadline[j] = deadline[i];
        this.last.set(body.subarray(b, b + 4), b);
        this.wakeUp(j);
      }
      if (closing <= 0) continue;
      const push = ((1 + bounce) * closing) / (inverseMass[i] + inverseMass[j]);
      const wi = push * inverseMass[i];
      velocity[vi] -= nx * wi;
      velocity[vi + 1] -= ny * wi;
      velocity[vi + 2] -= nz * wi;
      if (!free) continue;
      const wj = push * inverseMass[j];
      velocity[vj] += nx * wj;
      velocity[vj + 1] += ny * wj;
      velocity[vj + 2] += nz * wj;
    }
  }

  /** 겹친 만큼 무게대로 밀어낸다. 빠르기에는 넣지 않아 빽빽한 가운데가 튀어 오르지 않는다. 자고 있는 개체와 장애물은 밀리지 않는다 */
  private pushApart(): void {
    const { pairs, body, inverseMass, awake, capacity } = this;
    for (let round = 0; round < ITERATIONS; round++) {
      let touched = false;
      for (let p = 0; p < this.pairCount; p++) {
        const i = pairs[p * 2];
        const j = pairs[p * 2 + 1];
        const a = i * 4;
        const b = j * 4;
        const dx = body[b] - body[a];
        const dy = body[b + 1] - body[a + 1];
        const dz = body[b + 2] - body[a + 2];
        const touch = body[a + 3] + body[b + 3];
        const square = dx * dx + dy * dy + dz * dz;
        if (square >= touch * touch || square < 1e-12) continue;
        touched = true;
        const distance = Math.sqrt(square);
        const wj = j < capacity && awake[j] === 1 ? inverseMass[j] : 0;
        const scale = (touch - distance) / (distance * (inverseMass[i] + wj));
        const si = scale * inverseMass[i];
        body[a] -= dx * si;
        body[a + 1] -= dy * si;
        body[a + 2] -= dz * si;
        const sj = scale * wj;
        body[b] += dx * sj;
        body[b + 1] += dy * sj;
        body[b + 2] += dz * sj;
      }
      if (!touched) return;
    }
  }

  /** 조용한 개체와 때가 다 된 개체를 재운다 */
  private settle(): void {
    const { active, body, last, clock } = this;
    const still = (CALM_SPEED * STEP) ** 2;
    for (let n = 0; n < this.activeCount; n++) {
      const i = active[n];
      const at = i * 4;
      if (clock <= this.birth[i]) continue;
      if (clock - this.birth[i] < this.grow[i]) continue;
      const moved = (body[at] - last[at]) ** 2 + (body[at + 1] - last[at + 1]) ** 2 + (body[at + 2] - last[at + 2]) ** 2;
      this.calm[i] = moved < still ? this.calm[i] + 1 : 0;
      if (this.calm[i] < CALM_STEPS && clock < this.deadline[i]) continue;
      this.awake[i] = 0;
      this.settleAt(i);
      this.velocity.fill(0, i * 3, i * 3 + 3);
    }
  }
}
