import { clamp } from '../../lib/math/math';
import { createRandom } from '../../lib/math/random';

/**
 * 소시지 슈팅의 한 판 (docs/content/sausage.md "놀이"). 접시 위에서 몰려오는 적을 쏘며 버틴다: 이동, 저절로 나가는 총알, 적, 경험치, 강해지기.
 * 자리는 접시 평면의 (x, z) 미터다. GPU와 DOM에 의존하지 않고, 화면에 보일 일은 `events`로 남긴다.
 */

/** 접시가 게임판이 될 때 가로로 커지는 배율과 높이 배율 (`look.ts`의 `PLATE_PROFILE`에 곱한다) */
export const PLATE_SCALE = { wide: 14, high: 5 };
/** 주인공이 다닐 수 있는 반지름 (접시의 평평한 곳) */
export const ROAM_RADIUS = 8.1;
/** 적이 기어오르는 접시 가장자리 */
const RIM_RADIUS = 12.6;
/** 주인공이 맞는 반지름 */
const HERO_RADIUS = 0.42;
const HERO_SPEED = 3.9;
/** 의자 바퀴가 속도를 따라가는 빠르기 (1/초). 낮을수록 미끄러진다 */
const GLIDE = 7;
/** 쏠 때 의자가 뒤로 밀리는 속도 (m/s) */
const RECOIL = 0.28;
export const MAX_HEALTH = 5;
/** 한 번 맞은 뒤 다시 맞지 않는 시간 (초) */
const SAFE_SECONDS = 1.1;
/** 맞았을 때 둘레의 적을 밀어내는 거리와 속도 */
const SHOVE = { radius: 2.6, speed: 9 };
const BULLET_SPEED = 15;
const BULLET_SECONDS = 1;
const BULLET_RADIUS = 0.13;
/** 총알이 태어나는 자리: 붙은 적도 맞도록 총구가 아니라 몸 가까이에서 시작한다 (그림은 총구부터 보인다) */
const BULLET_START = 0.3;
/** 총알이 날아가는 높이이자 겨누는 평면의 높이 */
export const AIM_HEIGHT = 0.35;
/** 방울이 끌려오기 시작하는 거리 */
const DROP_PULL = 2.4;
const MAX_ENEMIES = 260;
/** 바닥에 남는 방울 수. 넘으면 오래된 것부터 사라진다 */
const MAX_DROPS = 140;

export type EnemyKind = 'pea' | 'fork' | 'tomato';

export interface EnemySpec {
  readonly radius: number;
  readonly speed: number;
  readonly health: number;
  /** 떨어뜨리는 경험치 방울 수 */
  readonly drops: number;
  /** 맞을 때 밀리는 정도 */
  readonly push: number;
  /** 나오기 시작하는 때 (초)와 나올 몫 */
  readonly from: number;
  readonly share: number;
}

export const ENEMIES: Readonly<Record<EnemyKind, EnemySpec>> = {
  pea: { radius: 0.26, speed: 1.55, health: 1, drops: 1, push: 3, from: 0, share: 10 },
  fork: { radius: 0.24, speed: 2.5, health: 2, drops: 1, push: 2.2, from: 20, share: 3 },
  tomato: { radius: 0.6, speed: 0.95, health: 12, drops: 6, push: 0.5, from: 40, share: 1 },
};
const KINDS = Object.keys(ENEMIES) as EnemyKind[];

export interface Enemy {
  readonly kind: EnemyKind;
  x: number;
  z: number;
  /** 밀려나는 속도 */
  pushX: number;
  pushZ: number;
  health: number;
  readonly speed: number;
  /** 태어난 뒤의 시간 (초). 걸음 박자에 쓴다 */
  age: number;
  /** 맞아 번쩍이는 남은 시간 */
  flash: number;
  /** 바라보는 각 (0이면 +Z) */
  yaw: number;
}

export interface Bullet {
  x: number;
  z: number;
  readonly vx: number;
  readonly vz: number;
  age: number;
  /** 더 뚫을 수 있는 적의 수 */
  pierce: number;
  readonly hit: Set<Enemy>;
}

export interface Drop {
  x: number;
  z: number;
  /** 주인공에게 끌려가는 속도. 0이면 가만히 있다 */
  pull: number;
  age: number;
}

/** 총의 지금 성능 */
export interface Gun {
  /** 쏘는 간격 (초) */
  readonly interval: number;
  /** 한 번에 나가는 줄기 */
  readonly streams: number;
  readonly pierce: number;
  readonly damage: number;
}

export type GameEvent =
  | { readonly type: 'shot' }
  | { readonly type: 'hit' | 'kill'; readonly kind: EnemyKind; readonly x: number; readonly z: number }
  | { readonly type: 'hurt' | 'level' | 'over' };

/** 레벨마다 총이 세지는 차례: 빠르게 → 줄기 하나 더 → 뚫기 → 세게, 다시 처음부터 */
export function gunAt(level: number): Gun {
  const ups = level - 1;
  const turns = (offset: number) => Math.floor((ups + 3 - offset) / 4);
  return {
    interval: Math.max(0.075, 0.27 * 0.82 ** turns(0)),
    streams: Math.min(7, 1 + turns(1)),
    pierce: turns(2),
    damage: 1 + turns(3),
  };
}

/** 다음 레벨까지 모을 방울 수 */
export const dropsFor = (level: number): number => Math.round(3 + level * 3 + level ** 2 * 0.5);

/** 적이 나오는 빠르기 (초당). 버틸수록 몰려든다 */
export const spawnRate = (seconds: number): number => Math.min(30, 1.6 + seconds * 0.07 + (seconds / 60) ** 2);

/** 뒤에 나오는 적일수록 몇 배 질기고 빠른지 */
export const toughness = (seconds: number): { readonly health: number; readonly speed: number } => ({
  health: 1 + (seconds / 50) ** 1.9,
  speed: 1 + Math.min(1, seconds / 260),
});

/** 두 각의 차이를 -π~π로 */
export const wrapAngle = (angle: number): number => angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2));

export class SausageGame {
  readonly hero = { x: 0, z: 0, vx: 0, vz: 0 };
  /** 겨누는 각 (0이면 +Z) */
  aim = 0;
  health = MAX_HEALTH;
  level = 1;
  /** 이번 레벨에서 모은 방울 */
  experience = 0;
  seconds = 0;
  kills = 0;
  safe = 0;
  readonly enemies: Enemy[] = [];
  readonly bullets: Bullet[] = [];
  readonly drops: Drop[] = [];
  /** 지난번 비운 뒤 일어난 일 (`drain`) */
  private events: GameEvent[] = [];
  private reload = 0;
  private spawnDebt = 0;
  private readonly random: () => number;

  constructor(seed = 11) {
    this.random = createRandom(seed);
  }

  get over(): boolean {
    return this.health <= 0;
  }

  get gun(): Gun {
    return gunAt(this.level);
  }

  /** 새 판 */
  reset(): void {
    Object.assign(this.hero, { x: 0, z: 0, vx: 0, vz: 0 });
    this.health = MAX_HEALTH;
    this.level = 1;
    this.experience = this.seconds = this.kills = this.safe = this.reload = this.spawnDebt = 0;
    this.enemies.length = this.bullets.length = this.drops.length = this.events.length = 0;
  }

  /** 그동안 일어난 일을 꺼내고 비운다 */
  drain(): GameEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  /** `moveX`·`moveZ`는 가려는 방향 (길이 1까지) */
  step(dt: number, moveX: number, moveZ: number): void {
    if (this.over) return;
    this.seconds += dt;
    this.safe = Math.max(0, this.safe - dt);
    this.move(dt, moveX, moveZ);
    this.shoot(dt);
    this.spawn(dt);
    this.fly(dt);
    this.chase(dt);
    this.collect(dt);
  }

  private move(dt: number, moveX: number, moveZ: number): void {
    const { hero } = this;
    const long = Math.max(1, Math.hypot(moveX, moveZ));
    const follow = 1 - Math.exp(-GLIDE * dt);
    hero.vx += ((moveX / long) * HERO_SPEED - hero.vx) * follow;
    hero.vz += ((moveZ / long) * HERO_SPEED - hero.vz) * follow;
    hero.x += hero.vx * dt;
    hero.z += hero.vz * dt;
    const far = Math.hypot(hero.x, hero.z);
    if (far > ROAM_RADIUS) {
      hero.x *= ROAM_RADIUS / far;
      hero.z *= ROAM_RADIUS / far;
    }
  }

  private shoot(dt: number): void {
    this.reload -= dt;
    if (this.reload > 0) return;
    const { interval, streams, pierce } = this.gun;
    this.reload += interval;
    const { hero } = this;
    for (let i = 0; i < streams; i++) {
      const angle = this.aim + (i - (streams - 1) / 2) * 0.13 + (this.random() - 0.5) * 0.04;
      const x = Math.sin(angle);
      const z = Math.cos(angle);
      this.bullets.push({ x: hero.x + x * BULLET_START, z: hero.z + z * BULLET_START, vx: x * BULLET_SPEED, vz: z * BULLET_SPEED, age: 0, pierce, hit: new Set() });
    }
    hero.vx -= Math.sin(this.aim) * RECOIL;
    hero.vz -= Math.cos(this.aim) * RECOIL;
    this.events.push({ type: 'shot' });
  }

  private spawn(dt: number): void {
    this.spawnDebt += spawnRate(this.seconds) * dt;
    while (this.spawnDebt >= 1) {
      this.spawnDebt--;
      if (this.enemies.length < MAX_ENEMIES) this.add(this.pickKind());
    }
  }

  private pickKind(): EnemyKind {
    const ready = KINDS.filter((kind) => this.seconds >= ENEMIES[kind].from);
    let at = this.random() * ready.reduce((sum, kind) => sum + ENEMIES[kind].share, 0);
    return ready.find((kind) => (at -= ENEMIES[kind].share) < 0) ?? 'pea';
  }

  /** 접시 가장자리의 화면 밖에서 나온다: 주인공과 너무 가까운 자리는 다시 고른다 */
  private add(kind: EnemyKind): void {
    const { hero } = this;
    let x = 0;
    let z = 0;
    for (let i = 0; i < 8; i++) {
      const angle = this.random() * Math.PI * 2;
      x = Math.sin(angle) * RIM_RADIUS;
      z = Math.cos(angle) * RIM_RADIUS;
      if (Math.hypot(x - hero.x, z - hero.z) > 7) break;
    }
    const tough = toughness(this.seconds);
    const { health, speed } = ENEMIES[kind];
    this.enemies.push({ kind, x, z, pushX: 0, pushZ: 0, health: Math.round(health * tough.health), speed: speed * tough.speed, age: this.random(), flash: 0, yaw: 0 });
  }

  private fly(dt: number): void {
    const { damage } = this.gun;
    for (const bullet of this.bullets) {
      bullet.age += dt;
      bullet.x += bullet.vx * dt;
      bullet.z += bullet.vz * dt;
      for (const enemy of this.enemies) {
        const reach = ENEMIES[enemy.kind].radius + BULLET_RADIUS;
        const dx = enemy.x - bullet.x;
        const dz = enemy.z - bullet.z;
        if (enemy.health <= 0 || dx * dx + dz * dz > reach * reach || bullet.hit.has(enemy)) continue;
        bullet.hit.add(enemy);
        this.wound(enemy, damage, bullet);
        if (bullet.pierce-- <= 0) {
          bullet.age = BULLET_SECONDS;
          break;
        }
      }
    }
    keep(this.bullets, (bullet) => bullet.age < BULLET_SECONDS);
    keep(this.enemies, (enemy) => enemy.health > 0);
  }

  private wound(enemy: Enemy, damage: number, { vx, vz }: Bullet): void {
    const { kind, x, z } = enemy;
    const { push, drops } = ENEMIES[kind];
    enemy.health -= damage;
    enemy.flash = 0.09;
    enemy.pushX += (vx / BULLET_SPEED) * push;
    enemy.pushZ += (vz / BULLET_SPEED) * push;
    if (enemy.health > 0) {
      this.events.push({ type: 'hit', kind, x, z });
      return;
    }
    this.kills++;
    this.events.push({ type: 'kill', kind, x, z });
    for (let i = 0; i < drops; i++) {
      const angle = (i / drops) * Math.PI * 2;
      const away = drops > 1 ? 0.4 : 0;
      const at = { x: x + Math.sin(angle) * away, z: z + Math.cos(angle) * away };
      // 가장자리에서 잡아도 주울 수 있는 자리로 굴러 내려온다
      const inside = Math.min(1, (ROAM_RADIUS + 0.6) / Math.hypot(at.x, at.z));
      this.drops.push({ x: at.x * inside, z: at.z * inside, pull: 0, age: 0 });
    }
    if (this.drops.length > MAX_DROPS) this.drops.splice(0, this.drops.length - MAX_DROPS);
  }

  private chase(dt: number): void {
    const { hero, enemies } = this;
    const calm = Math.exp(-7 * dt);
    for (const enemy of enemies) {
      const { speed } = enemy;
      enemy.age += dt;
      enemy.flash = Math.max(0, enemy.flash - dt);
      const dx = hero.x - enemy.x;
      const dz = hero.z - enemy.z;
      const far = Math.max(1e-4, Math.hypot(dx, dz));
      enemy.yaw = Math.atan2(dx, dz);
      enemy.x += ((dx / far) * speed + enemy.pushX) * dt;
      enemy.z += ((dz / far) * speed + enemy.pushZ) * dt;
      enemy.pushX *= calm;
      enemy.pushZ *= calm;
    }
    this.separate();
    for (const enemy of enemies) {
      const reach = ENEMIES[enemy.kind].radius + HERO_RADIUS;
      if (Math.hypot(hero.x - enemy.x, hero.z - enemy.z) < reach) {
        this.hurt();
        break;
      }
    }
  }

  /** 겹친 적끼리 반씩 밀어낸다 */
  private separate(): void {
    const { enemies } = this;
    for (let i = 0; i < enemies.length; i++) {
      const a = enemies[i];
      const ra = ENEMIES[a.kind].radius;
      for (let j = i + 1; j < enemies.length; j++) {
        const b = enemies[j];
        const reach = ra + ENEMIES[b.kind].radius;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const square = dx * dx + dz * dz;
        if (square >= reach * reach || square === 0) continue;
        const far = Math.sqrt(square);
        const shift = ((reach - far) / far) * 0.15;
        // 큰 것은 덜 밀린다
        const heavy = ra / reach;
        a.x -= dx * shift * (1 - heavy);
        a.z -= dz * shift * (1 - heavy);
        b.x += dx * shift * heavy;
        b.z += dz * shift * heavy;
      }
    }
  }

  private hurt(): void {
    if (this.safe > 0) return;
    this.health--;
    this.safe = SAFE_SECONDS;
    this.events.push({ type: 'hurt' });
    if (this.over) this.events.push({ type: 'over' });
    for (const enemy of this.enemies) {
      const dx = enemy.x - this.hero.x;
      const dz = enemy.z - this.hero.z;
      const far = Math.max(1e-4, Math.hypot(dx, dz));
      if (far > SHOVE.radius) continue;
      enemy.pushX += (dx / far) * SHOVE.speed;
      enemy.pushZ += (dz / far) * SHOVE.speed;
    }
  }

  private collect(dt: number): void {
    const { hero } = this;
    for (const drop of this.drops) {
      drop.age += dt;
      const dx = hero.x - drop.x;
      const dz = hero.z - drop.z;
      const far = Math.hypot(dx, dz);
      if (drop.pull === 0 && far > DROP_PULL) continue;
      drop.pull = clamp(drop.pull + 22 * dt, 2, 14);
      if (far < 0.35) {
        drop.age = Infinity;
        this.gain();
        continue;
      }
      drop.x += (dx / far) * drop.pull * dt;
      drop.z += (dz / far) * drop.pull * dt;
    }
    keep(this.drops, (drop) => drop.age < Infinity);
  }

  private gain(): void {
    this.experience++;
    if (this.experience < dropsFor(this.level)) return;
    this.experience = 0;
    this.level++;
    this.events.push({ type: 'level' });
  }
}

/** 배열을 그 자리에서 거른다 */
function keep<T>(items: T[], test: (item: T) => boolean): void {
  let count = 0;
  for (const item of items) if (test(item)) items[count++] = item;
  items.length = count;
}
