import { describe, expect, it } from 'vitest';
import { BODY, BONES, hitBody, MORPHS, SausageActor, SEAT, seatOrigin } from './actor';
import { OrbitCamera } from '../../lib/camera/orbitCamera';
import { gunAt, MAX_HEALTH, ROAM_RADIUS, SausageGame, wrapAngle, type Enemy } from './game';
import { plateHeight } from './look';
import { pointOnPlane, TopCamera } from './topCamera';
import { SAUSAGE_TUNING } from './tuning';

const DT = 1 / 120;
const run = (actor: SausageActor, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds / DT; i++) {
    actor.step(DT);
    each?.();
  }
};

describe('소시지', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(SAUSAGE_TUNING.problems).toEqual([]);
  });

  it('무엇을 눌러도 자세가 유한하고 표정은 0~1이며 프레임 사이에 튀지 않는다', () => {
    const actor = new SausageActor();
    const before = new Map(BONES.map((b) => [b, actor.bones[b]]));
    const check = () => {
      for (const bone of BONES) {
        const now = actor.bones[bone];
        now.forEach((v, i) => expect(Math.abs(v - before.get(bone)![i]), bone).toBeLessThan(0.3));
        before.set(bone, now);
      }
      for (const morph of MORPHS) {
        expect(actor.morphs[morph]).toBeGreaterThanOrEqual(0);
        expect(actor.morphs[morph]).toBeLessThanOrEqual(1);
      }
      expect(actor.stretch).toBeGreaterThanOrEqual(0.6);
      expect(actor.stretch).toBeLessThanOrEqual(1.35);
    };
    for (const action of ['wave', 'dance', 'jump', 'surprise', 'shy', 'dance', 'dance'] as const) {
      actor.play(action);
      actor.poke(0.8, [0, 0, -1]);
      run(actor, 0.7, check);
    }
  });

  it('점프는 떠올랐다가 접시에 내려앉고 공중에서 다시 뛰지 않는다', () => {
    const actor = new SausageActor();
    actor.play('jump');
    let top = 0;
    run(actor, 0.4, () => (top = Math.max(top, actor.lift)));
    actor.play('jump');
    run(actor, 2, () => (top = Math.max(top, actor.lift)));
    expect(top).toBeGreaterThan(0.2);
    expect(top).toBeLessThan(0.3);
    expect(actor.lift).toBe(0);
    expect(actor.action).toBeNull();
  });

  it('누르면 눌렸다가 제 모양으로 돌아온다', () => {
    const actor = new SausageActor();
    run(actor, 0.5);
    actor.poke(0.9, [0, 0, -1]);
    let least = 1;
    run(actor, 0.3, () => (least = Math.min(least, actor.stretch)));
    expect(least).toBeLessThan(0.93);
    expect(actor.morphs.Smile_Eyes).toBeGreaterThan(0.9);
    run(actor, 3);
    expect(actor.stretch).toBeCloseTo(1, 1);
    expect(actor.morphs.Smile_Eyes).toBeLessThan(0.01);
  });

  it('입 모양은 누르는 동안만 한다', () => {
    const actor = new SausageActor();
    actor.sing('O');
    run(actor, 0.5);
    expect(actor.morphs.Mouth_O).toBeGreaterThan(0.95);
    actor.sing(null);
    run(actor, 0.5);
    expect(actor.morphs.Mouth_O).toBeLessThan(0.05);
  });

  it('몸통에 닿는 시선만 누르기로 본다', () => {
    const middle = (BODY.bottom + BODY.top) / 2;
    expect(hitBody([0, middle, 4], [0, 0, -1])).toBeCloseTo(middle, 5);
    expect(hitBody([BODY.radius * 0.9, middle, 4], [0, 0, -1])).not.toBeNull();
    expect(hitBody([BODY.radius * 1.1, middle, 4], [0, 0, -1])).toBeNull();
    expect(hitBody([0, BODY.top + BODY.radius + 0.05, 4], [0, 0, -1])).toBeNull();
    // 뛰어오르면 판정도 함께 오른다
    expect(hitBody([0, BODY.top + BODY.radius + 0.05, 4], [0, 0, -1], 0.3)).not.toBeNull();
    // 뒤쪽은 누르지 않는다
    expect(hitBody([0, middle, 4], [0, 0, 1])).toBeNull();
  });
});

describe('앉은 자리', () => {
  it('의자가 돌면 좌판 위 자리도 축 둘레로 돈다', () => {
    expect(seatOrigin(0)).toEqual([0, SEAT.height, SEAT.forward]);
    const [x, y, z] = seatOrigin(Math.PI / 2);
    expect(x).toBeCloseTo(SEAT.forward);
    expect(y).toBe(SEAT.height);
    expect(z).toBeCloseTo(0);
  });

  it('춤출 때도 두 다리는 앞으로 들려 있다', () => {
    const actor = new SausageActor();
    actor.play('dance');
    for (let i = 0; i < 240; i++) {
      actor.step(1 / 60);
      expect(actor.bones['UpperLeg.L'][0]).toBeLessThan(-1.5);
      expect(actor.bones['UpperLeg.R'][0]).toBeLessThan(-1.5);
    }
  });
});

describe('슈팅', () => {
  /** `steer`가 정한 쪽으로 움직이며 가장 가까운 적을 겨눈다 */
  const play = (seconds: number, steer: (game: SausageGame) => readonly [number, number], seed?: number, each?: (game: SausageGame) => void) => {
    const game = new SausageGame(seed);
    for (let i = 0; i < seconds * 60 && !game.over; i++) {
      const { hero } = game;
      const near = game.enemies.reduce<Enemy | null>((best, e) => (!best || Math.hypot(e.x - hero.x, e.z - hero.z) < Math.hypot(best.x - hero.x, best.z - hero.z) ? e : best), null);
      if (near) game.aim = Math.atan2(near.x - hero.x, near.z - hero.z);
      game.step(1 / 60, ...steer(game));
      each?.(game);
    }
    return game;
  };
  const stay = () => [0, 0] as const;
  /** 가까운 적들에게서 물러나되 접시 가운데와 방울 쪽으로 끌린다 */
  const flee = (game: SausageGame): readonly [number, number] => {
    const { hero, enemies } = game;
    let x = -hero.x * 0.06;
    let z = -hero.z * 0.06;
    for (const e of enemies) {
      const far = Math.hypot(hero.x - e.x, hero.z - e.z);
      if (far < 4) {
        x += (hero.x - e.x) / far ** 3;
        z += (hero.z - e.z) / far ** 3;
      }
    }
    const drop = game.drops.find((d) => Math.hypot(d.x - hero.x, d.z - hero.z) < 5);
    if (drop) {
      x += (drop.x - hero.x) * 0.04;
      z += (drop.z - hero.z) * 0.04;
    }
    return [x * 4, z * 4];
  };

  it('겨눈 쪽의 적을 잡고, 떨어진 방울을 모으면 총이 세진다', () => {
    const game = play(40, flee);
    expect(game.kills).toBeGreaterThan(20);
    expect(game.level).toBeGreaterThan(1);
  });

  it('레벨이 오를수록 총이 약해지지 않고 네 레벨마다 네 가지가 모두 오른다', () => {
    for (let level = 1; level < 30; level++) {
      const [a, b] = [gunAt(level), gunAt(level + 1)];
      expect(b.interval).toBeLessThanOrEqual(a.interval);
      for (const key of ['streams', 'pierce', 'damage'] as const) expect(b[key]).toBeGreaterThanOrEqual(a[key]);
    }
    expect(gunAt(5)).toEqual({ interval: 0.27 * 0.82, streams: 2, pierce: 1, damage: 2 });
  });

  it('가만히 있으면 결국 지고, 피하며 쏘면 더 오래 버틴다', () => {
    const seeds = [1, 2, 3];
    const lasted = (steer: typeof flee) => seeds.map((seed) => play(150, steer, seed).seconds);
    const still = lasted(stay);
    const moving = lasted(flee);
    for (const seconds of still) expect(seconds).toBeLessThan(150);
    expect(Math.min(...moving)).toBeGreaterThan(30);
    expect(moving.reduce((a, b) => a + b)).toBeGreaterThan(still.reduce((a, b) => a + b));
  });

  it('주인공은 접시를 벗어나지 않고 모든 자리는 유한하다', () => {
    play(60, () => [1, 0.3], 4, (game) => {
      expect(Math.hypot(game.hero.x, game.hero.z)).toBeLessThanOrEqual(ROAM_RADIUS + 1e-6);
      for (const { x, z } of game.enemies) expect(Number.isFinite(x + z)).toBe(true);
      for (const { x, z, pull } of game.drops) if (pull === 0) expect(Math.hypot(x, z)).toBeLessThan(ROAM_RADIUS + 1);
    });
  });

  it('맞으면 잠깐 다시 맞지 않고, 새 판은 처음부터다', () => {
    const game = play(150, stay, 5);
    expect(game.over).toBe(true);
    expect(game.drain().filter((e) => e.type === 'hurt')).toHaveLength(MAX_HEALTH);
    game.reset();
    expect([game.health, game.level, game.seconds, game.enemies.length]).toEqual([MAX_HEALTH, 1, 0, 0]);
  });

  it('의자는 겨누는 쪽으로 가까운 길로 돈다', () => {
    const actor = new SausageActor();
    actor.yaw = 3;
    actor.aim = -3;
    run(actor, 0.5, () => expect(actor.yaw).toBeGreaterThan(2.9));
    expect(wrapAngle(actor.yaw + 3)).toBeCloseTo(0, 2);
  });

  it('화면 가운데는 카메라가 보는 자리를 가리킨다', () => {
    const top = new TopCamera(new OrbitCamera());
    for (let i = 0; i < 200; i++) top.update(1 / 60, true, { x: 2, z: -3 });
    const view = top.view({ pitchDegrees: 58, distance: 17 }, 30, 0.05, 80);
    const [x, y, z] = pointOnPlane(view, 0, 0, 1.6, view.target[1])!;
    expect([x, y, z].map((v) => Math.round(v * 100) / 100)).toEqual([2, 0.5, -3]);
    expect(pointOnPlane(view, 0.5, 0, 1.6, 0.5)![0]).toBeGreaterThan(2);
    expect(pointOnPlane(view, 0, 0.5, 1.6, 0.5)![2]).toBeLessThan(-3);
  });

  it('접시 높이는 단면을 따른다', () => {
    expect(plateHeight(0.3)).toBe(0);
    expect(plateHeight(0.92)).toBeCloseTo(0.075);
    expect(plateHeight(2)).toBeCloseTo(0.075);
  });
});
