import { capsuleGeometry, circleGeometry, coneGeometry, cylinderGeometry, latheGeometry, mergeGeometries, ringGeometry, sphereGeometry, type Geometry } from '../../../../lib/geometry';
import { createRandom } from '../../../../lib/math/random';
import { QUAT_IDENTITY, quatFromEuler, type Quat, type Vec3 } from '../../../../lib/math/math';
import type { RenderContext } from '../../../../lib/render';
import { InstanceSet, Material, Mesh, Node, Scene } from '../../../../lib/scene';
import { OUTLINE_MATERIAL, TOON_MATERIAL } from '../../../../lib/shading/wgsl';
import { AIM_HEIGHT, dropsFor, ENEMIES, MAX_HEALTH, PLATE_SCALE, ROAM_RADIUS, type Enemy, type EnemyKind, type GameEvent, type SausageGame } from '../../game';
import { plateHeight } from '../../look';
import { TUNED } from '../../tuning';

type Paint = Exclude<keyof typeof TUNED.game, 'cameraPitch' | 'cameraDistance' | 'ink'>;
type Part = readonly [geometry: Geometry, paint: Paint, inked?: boolean];

/** 총알이 총구를 벗어나 보이기 시작하는 거리 (주인공 축에서, 미터)와 총의 높이 */
const MUZZLE = { forward: 1.85, height: 1.11 };
const WHITE: Vec3 = [1, 1, 1];
const PUFF_LIMIT = 320;
/** 경험치 고리의 눈금 수 */
const TICKS = 28;

interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  age: number;
  life: number;
  paint: Paint;
}

/** 같은 모양 여러 개: 색 묶음과 (있으면) 같은 자리의 외곽선 */
class Crowd {
  private readonly parts: { set: InstanceSet; paint: Paint }[] = [];
  private readonly inks: InstanceSet[] = [];
  private count = 0;

  constructor(parent: Node, name: string, parts: readonly Part[], ink: Material | null, capacity = 64) {
    for (const [geometry, paint, inked = true] of parts) {
      const body = new Material(TOON_MATERIAL.name, { shadeEdges: [0.1, -0.5], shadeLevels: [1, 0.86, 0.78], rim: 0 }, `sausage ${name} ${paint}`);
      const set = new InstanceSet(geometry, body, ['instanceMatrix', 'instanceColor'], capacity, `${name} ${paint}`);
      this.parts.push({ set, paint });
      parent.add(set);
      if (!ink || !inked) continue;
      const hull = new InstanceSet(geometry, ink, ['instanceMatrix'], capacity, `${name} ${paint} ink`);
      this.inks.push(hull);
      parent.add(hull);
    }
  }

  begin(total: number): void {
    this.count = 0;
    for (const { set } of this.parts) set.setCount(total);
    for (const hull of this.inks) hull.setCount(total);
  }

  /** `paint`를 주면 부품의 색 대신 그 색, `flash`는 흰빛으로 번쩍이는 정도 */
  add(position: Vec3, rotation: Quat, scale: Vec3 | number, flash = 0, paint?: Paint): void {
    const i = this.count++;
    for (const part of this.parts) {
      const color = TUNED.game[paint ?? part.paint];
      part.set.setMatrix(i, position, rotation, scale);
      part.set.setColor(i, color.map((c, k) => c + (WHITE[k] - c) * flash));
    }
    for (const hull of this.inks) hull.setMatrix(i, position, rotation, scale);
  }
}

/**
 * 소시지 슈팅의 그림 (docs/content/sausage.md "그리기 길"): 주인공이 안은 총, 적 셋, 총알, 경험치 방울, 튀는 조각, 발밑의 체력·경험치 눈금.
 * 모두 코드로 지은 모양에 공용 툰·외곽선을 입혀 인스턴스로 그린다. 상태는 `SausageGame`에서 읽기만 한다.
 */
export class BattleGpuScene {
  readonly scene = new Scene('sausage battle');
  /** 주인공 몸에 붙일 총 (`SausageGpuScene.hold`) */
  readonly gun = new Node('gun');
  private readonly field = new Node('field');
  private readonly flare: Mesh;
  private readonly painted: { material: Material; paint: Paint }[] = [];
  private readonly ink = new Material(OUTLINE_MATERIAL.name, { thickness: 1.6 }, 'sausage battle ink');
  private readonly crowds: Record<EnemyKind, Crowd>;
  private readonly shadows: Crowd;
  private readonly bullets: Crowd;
  private readonly drops: Crowd;
  private readonly puffed: Crowd;
  private readonly marks: Crowd;
  private readonly puffs: Puff[] = [];
  private readonly random = createRandom(5);
  private kick = 0;

  constructor(private readonly render: RenderContext) {
    this.scene.add(this.field);
    this.buildPattern();
    this.shadows = new Crowd(this.field, 'foe shadow', [[flatDisc(), 'empty', false]], null, 256);
    this.crowds = {
      pea: new Crowd(this.field, 'pea', peaParts(), this.ink, 256),
      fork: new Crowd(this.field, 'fork', forkParts(), this.ink),
      tomato: new Crowd(this.field, 'tomato', tomatoParts(), this.ink),
    };
    const ball = sphereGeometry({ widthSegments: 14, heightSegments: 10 });
    this.bullets = new Crowd(this.field, 'bullet', [[ball, 'sauce']], this.ink, 128);
    this.drops = new Crowd(this.field, 'drop', [[dropShape(), 'drop']], this.ink, 128);
    this.puffed = new Crowd(this.field, 'puff', [[ball, 'sauce', false]], null, PUFF_LIMIT);
    this.marks = new Crowd(this.field, 'mark', [[ball, 'heart', false]], null);
    this.flare = this.buildGun();
    render.addScene(this.scene);
  }

  /** 일어난 일을 조각과 반동으로 */
  react(events: readonly GameEvent[], game: SausageGame): void {
    for (const event of events) {
      if (event.type === 'shot') this.kick = 1;
      else if (event.type === 'hit') this.burst(event.x, event.z, 'sauce', 3, 0.07);
      else if (event.type === 'kill') this.burst(event.x, event.z, event.kind, event.kind === 'tomato' ? 26 : 8, event.kind === 'tomato' ? 0.16 : 0.1);
      else if (event.type === 'level') this.burst(game.hero.x, game.hero.z, 'drop', 30, 0.11);
      else if (event.type === 'hurt') this.burst(game.hero.x, game.hero.z, 'heart', 16, 0.11);
    }
  }

  /** `grown`은 접시가 게임판으로 커진 정도 (0~1). 다 커지기 전에는 판 위의 것을 그리지 않는다 */
  update(seconds: number, game: SausageGame, grown: number, thickness: number): void {
    this.ink.set('thickness', thickness).set('ink', [...TUNED.look.ink]);
    for (const { material, paint } of this.painted) material.set('color', [...TUNED.game[paint]]);
    this.kick *= Math.exp(-16 * seconds);
    this.gun.setPosition(0, 0, -0.16 * this.kick);
    this.flare.visible = this.kick > 0.55;
    this.flare.setScale(0.14 + 0.2 * this.kick);
    this.field.visible = grown > 0.98;
    if (!this.field.visible) return;
    this.drawEnemies(game);
    this.drawBullets(game);
    this.drawDrops(game);
    this.drawMarks(game);
    this.drawPuffs(seconds);
  }

  dispose(): void {
    this.render.removeScene(this.scene);
  }

  // ---------- 판 위의 것 ----------

  private drawEnemies(game: SausageGame): void {
    const counts: Record<EnemyKind, number> = { pea: 0, fork: 0, tomato: 0 };
    for (const { kind } of game.enemies) counts[kind]++;
    for (const kind of Object.keys(counts) as EnemyKind[]) this.crowds[kind].begin(counts[kind]);
    this.shadows.begin(game.enemies.length);
    for (const enemy of game.enemies) {
      const ground = plateHeight(Math.hypot(enemy.x, enemy.z) / PLATE_SCALE.wide) * PLATE_SCALE.high;
      const { radius } = ENEMIES[enemy.kind];
      const size = radius * 1.05;
      this.shadows.add([enemy.x + 0.06, ground + 0.02, enemy.z - 0.05], QUAT_IDENTITY, [size, 1, size]);
      this.place(enemy, ground);
    }
  }

  /** 걸음: 완두콩은 통통 튀고, 포크는 앞으로 기울어 콕콕 뛰고, 토마토는 뒤뚱거린다 */
  private place(enemy: Enemy, ground: number): void {
    const { kind, x, z, yaw, age } = enemy;
    const crowd = this.crowds[kind];
    const flash = enemy.flash > 0 ? 0.75 : 0;
    if (kind === 'pea') {
      const hop = Math.abs(Math.sin(age * 9));
      const tall = 0.86 + hop * 0.2;
      crowd.add([x, ground + hop * 0.16, z], quatFromEuler(0, yaw, 0), [1.06 / tall, tall, 1.06 / tall], flash);
    } else if (kind === 'fork') {
      const hop = Math.abs(Math.sin(age * 7));
      crowd.add([x, ground + hop * 0.3, z], turnThenLean(yaw, 0.5 + hop * 0.35, 0), 1, flash);
    } else {
      crowd.add([x, ground + Math.abs(Math.sin(age * 4)) * 0.05, z], turnThenLean(yaw, 0.08, Math.sin(age * 4) * 0.16), 1, flash);
    }
  }

  private drawBullets(game: SausageGame): void {
    const shown = game.bullets.filter((b) => Math.hypot(b.vx, b.vz) * b.age > MUZZLE.forward - 0.3);
    this.bullets.begin(shown.length);
    for (const { x, z, vx, vz, age } of shown) {
      const past = Math.hypot(vx, vz) * age - MUZZLE.forward;
      const fall = Math.max(0, 1 - Math.max(0, past) / 2);
      this.bullets.add([x, AIM_HEIGHT + (MUZZLE.height - AIM_HEIGHT) * fall * fall, z], quatFromEuler(0, Math.atan2(vx, vz), 0), [0.1, 0.1, 0.2]);
    }
  }

  private drawDrops(game: SausageGame): void {
    this.drops.begin(game.drops.length);
    for (const { x, z, age } of game.drops) {
      const pop = Math.min(1, age * 6) * 0.85;
      this.drops.add([x, 0.06 + Math.sin(age * 4) * 0.03, z], quatFromEuler(0, age * 2, 0), pop);
    }
  }

  /** 발밑의 눈금: 안쪽 앞은 체력, 바깥 고리는 다음 레벨까지의 경험치 */
  private drawMarks(game: SausageGame): void {
    const { hero, health, experience, level, safe } = game;
    this.marks.begin(MAX_HEALTH + TICKS);
    const blink = safe > 0 && Math.sin(safe * 26) > 0 ? 0.6 : 0;
    for (let i = 0; i < MAX_HEALTH; i++) {
      const angle = (i - (MAX_HEALTH - 1) / 2) * 0.3;
      this.marks.add([hero.x + Math.sin(angle) * 0.86, 0.05, hero.z + Math.cos(angle) * 0.86], QUAT_IDENTITY, [0.095, 0.05, 0.095], blink, i < health ? 'heart' : 'empty');
    }
    const lit = (experience / dropsFor(level)) * TICKS;
    for (let i = 0; i < TICKS; i++) {
      const angle = (i / TICKS) * Math.PI * 2;
      this.marks.add([hero.x + Math.sin(angle) * 1.1, 0.03, hero.z + Math.cos(angle) * 1.1], QUAT_IDENTITY, [0.045, 0.025, 0.045], 0, i < lit ? 'drop' : 'empty');
    }
  }

  private burst(x: number, z: number, paint: Paint, count: number, size: number): void {
    const { random } = this;
    for (let i = 0; i < count && this.puffs.length < PUFF_LIMIT; i++) {
      const angle = random() * Math.PI * 2;
      const speed = 1 + random() * 3.2;
      this.puffs.push({ x, y: 0.3, z, vx: Math.sin(angle) * speed, vy: 1.5 + random() * 2.5, vz: Math.cos(angle) * speed, size: size * (0.6 + random() * 0.8), age: 0, life: 0.35 + random() * 0.35, paint });
    }
  }

  private drawPuffs(seconds: number): void {
    let count = 0;
    for (const puff of this.puffs) {
      puff.age += seconds;
      if (puff.age >= puff.life) continue;
      puff.vy -= 12 * seconds;
      puff.x += puff.vx * seconds;
      puff.y = Math.max(0.04, puff.y + puff.vy * seconds);
      puff.z += puff.vz * seconds;
      this.puffs[count++] = puff;
    }
    this.puffs.length = count;
    this.puffed.begin(count);
    for (const { x, y, z, size, age, life, paint } of this.puffs) this.puffed.add([x, y, z], QUAT_IDENTITY, size * (1 - (age / life) ** 2), 0, paint);
  }

  // ---------- 짓기 ----------

  private paint(paint: Paint, flat = false): Material {
    const material = new Material(TOON_MATERIAL.name, { shadeEdges: [0.1, -0.5], shadeLevels: flat ? [1, 1, 1] : [1, 0.86, 0.78], rim: 0 }, `sausage battle ${paint}`);
    this.painted.push({ material, paint });
    return material.set('color', [...TUNED.game[paint]]);
  }

  /** 접시 안쪽 무늬: 고리 둘과 점. 움직이는 것이 보이게 한다 */
  private buildPattern(): void {
    const ring = (radius: number, width: number) => ringGeometry({ innerRadius: radius - width, outerRadius: radius, thetaSegments: 128 }).rotateX(-Math.PI / 2);
    const shapes = [ring(ROAM_RADIUS + 0.45, 0.14), ring(ROAM_RADIUS + 0.15, 0.05)];
    for (let r = 2; r < ROAM_RADIUS; r += 2) {
      const count = Math.round(r * 3);
      for (let i = 0; i < count; i++) {
        const angle = ((i + (r / 2) * 0.5) / count) * Math.PI * 2;
        shapes.push(circleGeometry({ radius: 0.07, segments: 12 }).rotateX(-Math.PI / 2).translate(Math.sin(angle) * r, 0, Math.cos(angle) * r));
      }
    }
    this.field.add(new Mesh(mergeGeometries(shapes), this.paint('pattern', true), 'plate pattern').setPosition(0, 0.006, 0));
  }

  /**
   * 몸집만 한 케첩 총. 캐릭터 축(+Z 앞)에서 몸 앞에 안긴다: 둥근 몸통, 굵은 총열, 벌어진 총구, 위에 누운 케첩 통. 총구 불꽃을 돌려준다.
   */
  private buildGun(): Mesh {
    /** 눕힌 회전체 (점은 반지름과 앞뒤 자리) */
    const turned = (points: readonly (readonly [number, number])[], x = 0, y = 0) => latheGeometry({ points, segments: 28 }).rotateX(Math.PI / 2).translate(x, y, 0);
    const y = 0.5;
    const parts: readonly Part[] = [
      [turned([[0, 0.27], [0.16, 0.27], [0.23, 0.34], [0.24, 0.42], [0.24, 0.84], [0.2, 0.92], [0, 0.92]], 0, y), 'gun'],
      [turned([[0, 0.9], [0.145, 0.9], [0.145, 1.42], [0, 1.42]], 0, y), 'gunLight'],
      [mergeGeometries([turned([[0, 0.99], [0.185, 0.99], [0.185, 1.07], [0, 1.07]], 0, y), turned([[0, 1.18], [0.185, 1.18], [0.185, 1.26], [0, 1.26]], 0, y)]), 'gun'],
      [turned([[0, 1.38], [0.16, 1.38], [0.28, 1.6], [0.28, 1.66], [0.21, 1.66], [0.14, 1.48], [0, 1.48]], 0, y), 'gunDark'],
      [turned([[0, 0.34], [0.09, 0.34], [0.13, 0.4], [0.13, 0.78], [0.07, 0.88], [0, 0.88]], 0, y + 0.23), 'sauce'],
      [turned([[0, 0.86], [0.065, 0.86], [0.025, 1.06], [0, 1.06]], 0, y + 0.23), 'gunLight'],
    ];
    for (const [geometry, paint] of parts) {
      this.gun.add(new Mesh(geometry, this.paint(paint), `gun ${paint}`), new Mesh(geometry, this.ink, `gun ${paint} ink`));
    }
    const flare = new Mesh(sphereGeometry({ widthSegments: 12, heightSegments: 8 }), this.paint('flare', true), 'gun flare');
    flare.setPosition(0, y, 1.76);
    flare.visible = false;
    this.gun.add(flare);
    return flare;
  }
}

/** 바라보는 쪽으로 돌린 뒤 앞(`lean`)과 옆(`sway`)으로 기운다 */
function turnThenLean(yaw: number, lean: number, sway: number): Quat {
  // 오일러 차례가 XYZ(Z를 먼저)라 Y를 나중에 걸려면 따로 곱한다
  const s = Math.sin(yaw / 2);
  const c = Math.cos(yaw / 2);
  const [x, y, z, w] = quatFromEuler(lean, 0, sway);
  return [c * x + s * z, c * y + s * w, c * z - s * x, c * w - s * y];
}

const flatDisc = (): Geometry => circleGeometry({ radius: 1, segments: 20 }).rotateX(-Math.PI / 2);

/** 앞(+Z)을 보는 두 눈과 화난 눈썹 */
function angryEyes(y: number, z: number, gap: number, size: number): Geometry {
  const eye = (side: number) => sphereGeometry({ radius: size, widthSegments: 10, heightSegments: 8 }).scale(1, 1.25, 0.6).translate(side * gap, y, z);
  const brow = (side: number) => capsuleGeometry({ radius: size * 0.3, height: size * 2.2, capSegments: 3, radialSegments: 6 }).rotateZ(Math.PI / 2 + side * 0.5).translate(side * gap, y + size * 1.9, z);
  return mergeGeometries([eye(-1), eye(1), brow(-1), brow(1)]);
}

function peaParts(): Part[] {
  const r = ENEMIES.pea.radius;
  return [
    [sphereGeometry({ radius: r, widthSegments: 20, heightSegments: 14 }).translate(0, r, 0), 'pea'],
    [angryEyes(r * 1.35, r * 0.86, 0.085, 0.04), 'foeEye', false],
  ];
}

/** 거꾸로 선 포크: 손잡이 끝으로 뛰고 살이 위로 선다. 기울면 살이 앞을 겨눈다 */
function forkParts(): Part[] {
  const bar = (radius: number, height: number, x: number, y: number) => capsuleGeometry({ radius, height, capSegments: 4, radialSegments: 10 }).translate(x, y, 0);
  const tines = [-0.13, -0.043, 0.043, 0.13].map((x) => bar(0.024, 0.3, x, 1.24));
  return [
    [mergeGeometries([bar(0.055, 0.7, 0, 0.42), sphereGeometry({ radius: 0.17, widthSegments: 16, heightSegments: 10 }).scale(1, 0.85, 0.3).translate(0, 0.98, 0), ...tines]), 'fork'],
    [angryEyes(0.97, 0.055, 0.065, 0.03), 'foeEye', false],
  ];
}

function tomatoParts(): Part[] {
  const r = ENEMIES.tomato.radius;
  const leaf = (i: number) => coneGeometry({ radius: 0.1, height: 0.42, radialSegments: 8 }).scale(1, 1, 0.4).rotateX(Math.PI / 2 + 0.25).translate(0, 0, 0.2).rotateY((i / 5) * Math.PI * 2).translate(0, r * 1.72, 0);
  return [
    [sphereGeometry({ radius: r, widthSegments: 28, heightSegments: 18 }).scale(1, 0.86, 1).translate(0, r * 0.86, 0), 'tomato'],
    [mergeGeometries([...[0, 1, 2, 3, 4].map(leaf), cylinderGeometry({ radiusTop: 0.04, radiusBottom: 0.05, height: 0.2, radialSegments: 10 }).translate(0, r * 1.85, 0)]), 'leaf'],
    [angryEyes(r * 1.1, r * 0.9, 0.18, 0.075), 'foeEye', false],
  ];
}

/** 머스터드 방울 */
const dropShape = (): Geometry => latheGeometry({ points: [[0, 0], [0.09, 0.02], [0.12, 0.09], [0.09, 0.17], [0.03, 0.26], [0, 0.3]], segments: 14 });
