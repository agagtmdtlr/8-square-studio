import { describe, expect, it } from 'vitest';
import { add, dot, length, normalize, quatRotateVec3, scale, sub, type Vec3 } from '../../lib/math/math';
import { groundNormal, groundRadius } from '../../lib/physics/collision';
import { PLAYER_RADIUS } from '../../lib/character/player';
import { HUSH, hushLevel } from './objects/hush';
import { FOLD_DIRECTION, keepInside, MEADOW, MEADOW_CENTER, MEADOW_GROUND, meadowHeight, meadowPoint } from './objects/meadowTerrain';
import { createPoles, POLES, poleWires } from './objects/poleLine';
import { gustAt, panOf, Soundscape, SOUNDSCAPE, type SoundInput } from './objects/soundscape';
import { CAMCORDER, formatTimecode, hudTextRects, hudUnit, recDotOn } from './objects/camcorder';
import { filmLookUnit } from '../../lib/shading/post/passes/filmLook/params';
import { createPassRandom } from '../../lib/shading/post/passes/random';
import { createRandom } from '../../lib/math/random';
import { GIANT_JOINTS, giantBodyArrays } from './objects/giantBody';
import { bendPitch, bendRoll, createGiants, footCycle, GIANT_GAIT, giantGirth, giantPose, giantReach, GIANTS, stepGiant } from './objects/giants';
import { Lightning, LIGHTNING, lightningStrike, strikeFlash } from './objects/lightning';
import { RAIN, rainVelocity } from './objects/rain';
import { fallenTvs, growScale, SKY_TVS, SkyTvField, skyTvAt, tvFacing, tvSignal } from './objects/skyTvs';
import { Wind, windDirection, windStrength, WIND } from './objects/wind';
import { FIRST_PERSON, FirstPersonCamera } from './firstPersonCamera';
import { MEADOW_SPAWN, MeadowWorld } from './world';
import { MEADOW_TUNING, TUNED } from './tuning';

describe('초원 땅', () => {
  it('땅 위의 점이 캐릭터가 걷는 땅의 높이와 맞는다', () => {
    for (const [x, z] of [[0, 0], [37, -12], [-80, 64], [120, 30], [-140, -60]]) {
      const p = meadowPoint(x, z);
      const fromCenter = sub(p, MEADOW_CENTER);
      const dir = normalize(fromCenter);
      expect(length(fromCenter)).toBeCloseTo(groundRadius(MEADOW_GROUND, dir), 4);
      // 수평 좌표를 그대로 되찾는다 (높이 함수가 수평 좌표로 정해진다).
      expect(dir[0] * MEADOW.curvature).toBeCloseTo(x, 2);
      expect(dir[2] * MEADOW.curvature).toBeCloseTo(z, 2);
    }
  });

  it('갈 수 있는 곳은 걸어 오를 수 있을 만큼 완만하다', () => {
    let steepest = 0;
    for (let x = -MEADOW.bound; x <= MEADOW.bound; x += 3.7) {
      for (let z = -MEADOW.bound; z <= MEADOW.bound; z += 3.7) {
        if (Math.hypot(x, z) > MEADOW.bound) continue;
        const dir = normalize(sub(meadowPoint(x, z), MEADOW_CENTER));
        steepest = Math.max(steepest, Math.acos(dot(dir, groundNormal(MEADOW_GROUND, dir))));
      }
    }
    expect((steepest * 180) / Math.PI).toBeLessThan(35);
  });

  it('먼 땅이 구의 곡면을 이기고 들려 눈에 들어온다', () => {
    const mean = (r: number) => Array.from({ length: 24 }, (_, i) => meadowHeight(r * Math.cos(i), r * Math.sin(i)) - (r * r) / (2 * MEADOW.curvature)).reduce((a, b) => a + b, 0) / 24;
    expect(mean(700)).toBeGreaterThan(mean(100) + 40);
  });

  it('접히는 쪽 땅은 이음매 없이 말려 올라가 머리 위에서 뒤집힌다', () => {
    const [fx, fz] = FOLD_DIRECTION;
    const at = (u: number, lift = 0) => meadowPoint(u * fx, u * fz, lift);
    // 접히는 줄 앞뒤가 이어진다
    const { start } = MEADOW.fold;
    expect(length(sub(at(start + 0.01), at(start - 0.01)))).toBeLessThan(0.05);
    // 같은 거리를 가면 땅 위에서도 비슷한 거리를 간다 (늘어나거나 찢어지지 않는다)
    for (let u = 0; u < 1300; u += 20) {
      const step = length(sub(at(u + 5), at(u)));
      expect(step).toBeGreaterThan(3.5);
      expect(step).toBeLessThan(8);
    }
    // 끝에서는 땅의 위쪽이 아래를 본다
    expect(sub(at(1250, 5), at(1250))[1]).toBeLessThan(-4);
    expect(at(1250)[1]).toBeGreaterThan(400);
    // 갈 수 있는 곳은 접히는 줄 앞이다
    expect(MEADOW.bound).toBeLessThan(start);
  });

  it('전봇대가 휜 땅을 따라 서고, 전선이 이웃을 잇는다', () => {
    const poles = createPoles();
    for (const { base, top } of poles) expect(length(sub(top, base))).toBeCloseTo(POLES.height + 0.6, 0);
    expect(poles[0].top[1]).toBeGreaterThan(poles[0].base[1]);
    const last = poles[poles.length - 1];
    expect(last.top[1]).toBeLessThan(last.base[1]);
    const wires = poleWires(poles);
    expect(wires).toHaveLength((poles.length - 1) * 2);
    expect(wires[0][0]).toEqual(poles[0].arms[0]);
  });

  it('갈 수 있는 곳 밖으로 나간 자리를 안으로 되돌린다', () => {
    expect(keepInside([10, 0, 20])).toBeNull();
    const back = keepInside([300, 5, 0]);
    expect(back?.position[0]).toBeCloseTo(MEADOW.bound, 9);
    expect(back?.position.slice(1)).toEqual([5, 0]);
    expect(back?.outward).toEqual([1, 0, 0]);
  });
});

describe('초원 월드', () => {
  it('시작 지점 캐릭터가 땅 위에 서 있다', () => {
    expect(length(sub(MEADOW_SPAWN, meadowPoint(0, 0)))).toBeCloseTo(PLAYER_RADIUS, 4);
    const world = new MeadowWorld();
    for (let i = 0; i < 1200; i++) {
      world.fixedStep(1 / 120, { direction: [0, 0, 0] });
      if (i < 120) continue;
      const p = world.player.position;
      const above = length(sub(p, MEADOW_CENTER)) - groundRadius(MEADOW_GROUND, normalize(sub(p, MEADOW_CENTER)));
      expect(above).toBeGreaterThan(PLAYER_RADIUS * 0.8);
      expect(above).toBeLessThan(PLAYER_RADIUS * 1.2);
    }
  });

  it('걸어서 갈 수 있는 곳 밖으로 나가지 못한다', () => {
    const world = new MeadowWorld();
    world.player.position = meadowPoint(MEADOW.bound - 2, 0, PLAYER_RADIUS);
    world.player.previousPosition = world.player.position;
    for (let i = 0; i < 600; i++) world.fixedStep(1 / 120, { direction: [1, 0, 0] });
    expect(Math.hypot(world.player.position[0], world.player.position[2])).toBeLessThanOrEqual(MEADOW.bound + 1e-6);
  });

  it('해는 땅 위에 떠 있다 (낮)', () => {
    const world = new MeadowWorld();
    const env = world.environment(1);
    expect(env.lightDirection[1]).toBeGreaterThan(0.5);
  });
});

describe('초원 바람', () => {
  it('세기가 잔잔함과 거셈 사이를 오간다', () => {
    const samples = Array.from({ length: 800 }, (_, i) => windStrength(i * 0.25));
    expect(Math.min(...samples)).toBeCloseTo(WIND.calm, 2);
    expect(Math.max(...samples)).toBeGreaterThan(0.95);
  });

  it('방향은 단위 벡터이고 기본 방향 둘레에서 흔들린다', () => {
    for (let t = 0; t < WIND.headingPeriod; t += 5) {
      const [x, z] = windDirection(t);
      expect(Math.hypot(x, z)).toBeCloseTo(1, 6);
      expect(x * Math.cos(WIND.heading) + z * Math.sin(WIND.heading)).toBeGreaterThan(Math.cos(WIND.headingSwing) - 1e-9);
    }
  });

  it('첫 화면에서 바람이 불고, 돌풍 띠가 앞으로 나아간다', () => {
    const wind = new Wind();
    expect(wind.frame(1).strength).toBeGreaterThan(0.5);
    for (let i = 0; i < 120; i++) wind.step(1 / 120);
    const after = wind.frame(1);
    expect(after.gustTravel).toBeGreaterThan(WIND.gustSpeed[0] * 0.99);
    expect(after.time).toBeCloseTo(WIND.startTime + 1, 6);
    expect(wind.frame(0.5).gustTravel).toBeLessThan(after.gustTravel);
  });
});

describe('하늘 텔레비전', () => {
  const at = (x: number, z: number) => meadowPoint(x, z, PLAYER_RADIUS);
  const horizontal = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[2] - b[2]);

  it('같은 칸은 늘 같은 텔레비전이다', () => {
    expect(skyTvAt(1, 3, -7)).toEqual(skyTvAt(1, 3, -7));
    expect(skyTvAt(0, 3, -7)).not.toEqual(skyTvAt(0, 4, -7));
  });

  it('크기·높이·회전이 정한 범위 안이다', () => {
    let filled = 0;
    for (let layer = 0; layer < SKY_TVS.layers.length; layer++) {
      for (let ix = -10; ix < 10; ix++) {
        for (let iz = -10; iz < 10; iz++) {
          const tv = skyTvAt(layer, ix, iz);
          if (!tv) continue;
          filled++;
          expect(tv.size).toBeGreaterThanOrEqual(SKY_TVS.size[0]);
          expect(tv.size).toBeLessThanOrEqual(SKY_TVS.huge.size[1]);
          expect(Math.hypot(...tvFacing(tv, [0, 0, 0], 3, 0.4))).toBeCloseTo(1, 6);
          // 높이를 더하면 수평 자리도 h/R만큼 바깥으로 밀리므로 비탈에서 조금 어긋난다.
          const ground = meadowPoint(tv.position[0], tv.position[2]);
          const altitude = length(sub(tv.position, MEADOW_CENTER)) - length(sub(ground, MEADOW_CENTER));
          expect(altitude).toBeGreaterThan(SKY_TVS.layers[layer].altitude[0] - 1.5);
          expect(altitude).toBeLessThan(SKY_TVS.layers[layer].altitude[1] + 1.5);
        }
      }
    }
    const total = SKY_TVS.layers.length * 400;
    expect(filled / total).toBeGreaterThan(SKY_TVS.fill - 0.08);
    expect(filled / total).toBeLessThan(SKY_TVS.fill + 0.08);
  });

  it('플레이어 둘레에 스폰하고, 멀어지면 없앤다', () => {
    const field = new SkyTvField();
    const first = field.update(at(0, 0), 0);
    expect(first.spawned).toBeGreaterThan(200);
    for (const tv of field.tvs) expect(horizontal(tv.position, [0, 0, 0])).toBeLessThan(SKY_TVS.despawnRadius);

    const keysBefore = new Set([...field.tvs].map((tv) => tv.key));
    const player = at(120, -60);
    const moved = field.update(player, 10);
    expect(moved.spawned).toBeGreaterThan(0);
    expect(moved.despawned).toBeGreaterThan(0);
    for (const tv of field.tvs) {
      expect(horizontal(tv.position, player)).toBeLessThanOrEqual(SKY_TVS.despawnRadius);
      // 새로 스폰한 것만 새 시각을 갖는다.
      expect(tv.spawnedAt).toBe(keysBefore.has(tv.key) ? 0 : 10);
    }
    // 같은 자리에서 다시 불러도 바뀌지 않는다.
    expect(field.update(player, 11)).toEqual({ spawned: 0, despawned: 0 });
  });

  it('정적에는 하늘의 텔레비전이 모두 켜져 플레이어를 마주 보고 같은 빛을 낸다', () => {
    const player = at(0, 0);
    const field = new SkyTvField();
    field.update(player, 0);
    const tvs = [...field.tvs];
    expect(tvs.some((tv) => tv.dead)).toBe(true);
    for (const tv of tvs) {
      const front = quatRotateVec3(tvFacing(tv, player, 60, 1), [0, 0, 1]);
      const to = normalize(sub(player, tv.position));
      const flat = Math.hypot(front[0], front[2]) * Math.hypot(to[0], to[2]);
      if (Math.hypot(to[0], to[2]) > 0.3) expect((front[0] * to[0] + front[2] * to[2]) / flat).toBeGreaterThan(0.8);
      expect(tvSignal(tv, 60, 1)).toEqual(tvSignal(tvs[0], 60, 1));
      if (tv.dead) expect(tvSignal(tv, 60, 0)).toEqual([0, 0, 0]);
    }
    // 떨어진 텔레비전은 돌지 않는다
    const [fallen] = fallenTvs();
    expect(tvFacing(fallen, player, 60, 1)).toEqual(tvFacing(fallen, player, 3, 0));
  });

  it('돌아오면 같은 자리에 같은 텔레비전이 있다', () => {
    const field = new SkyTvField();
    field.update(at(0, 0), 0);
    const original = new Map([...field.tvs].map((tv) => [tv.key, tv.position]));
    field.update(at(700, 0), 1);
    field.update(at(0, 0), 2);
    for (const tv of field.tvs) if (original.has(tv.key)) expect(tv.position).toEqual(original.get(tv.key));
    expect(field.count).toBe(original.size);
  });

  it('스폰되면 커지며 나타난다', () => {
    expect(growScale(0)).toBeCloseTo(0, 6);
    expect(growScale(SKY_TVS.growSeconds)).toBeCloseTo(1, 6);
    expect(growScale(Infinity)).toBeCloseTo(1, 6);
    expect(Math.max(...[0.5, 0.6, 0.7, 0.8].map((k) => growScale(k * SKY_TVS.growSeconds)))).toBeGreaterThan(1);
  });

  it('월드가 플레이어를 따라 하늘 텔레비전을 스폰한다', () => {
    const world = new MeadowWorld();
    expect(world.skyTvs.count).toBeGreaterThan(200);
    for (const tv of world.skyTvList()) expect(growScale(world.time - tv.spawnedAt)).toBe(1);
  });
});

describe('비', () => {
  it('빗줄기가 아래로 떨어지고 바람 방향으로 밀리며, 바람이 셀수록 더 비스듬하다', () => {
    const calm = rainVelocity({ direction: [0.6, -0.8], strength: 0, gustTravel: 0, time: 0 });
    const gusty = rainVelocity({ direction: [0.6, -0.8], strength: 1, gustTravel: 0, time: 0 });
    expect(calm[1]).toBe(-RAIN.fallSpeed);
    expect(Math.hypot(calm[0], calm[2])).toBeCloseTo(RAIN.drift[0], 6);
    expect(Math.hypot(gusty[0], gusty[2])).toBeCloseTo(RAIN.drift[1], 6);
    expect(gusty[0] / gusty[2]).toBeCloseTo(0.6 / -0.8, 6);
    // 가장 거센 바람에도 빗줄기는 수직에서 45도보다 덜 기운다.
    expect(Math.hypot(gusty[0], gusty[2])).toBeLessThan(RAIN.fallSpeed);
  });
});

describe('번개', () => {
  it('같은 번호의 번개는 늘 같고, 플레이어 둘레 정해진 거리와 구름 높이에서 친다', () => {
    const player = MEADOW_SPAWN;
    for (let i = 0; i < 40; i++) {
      const a = lightningStrike(i, 10, player);
      expect(lightningStrike(i, 10, player)).toEqual(a);
      const distance = Math.hypot(a.cloud[0] - player[0], a.cloud[2] - player[2]);
      expect(distance).toBeGreaterThan(LIGHTNING.distance[0] - 1);
      // 구름 높이만큼 구의 바깥으로 벌어진다 (거리 × 높이 / 반지름)
      expect(distance).toBeLessThan(LIGHTNING.distance[1] * (1 + (LIGHTNING.cloudHeight[1] + 40) / MEADOW.curvature));
      expect(a.cloud[1]).toBeGreaterThan(LIGHTNING.cloudHeight[0] - 30);
      if (a.bolt.length > 0) {
        expect(a.bolt).toHaveLength(LIGHTNING.segments + 1);
        expect(a.bolt[0]).toEqual(a.cloud);
        // 줄기는 땅까지 내려온다.
        expect(a.bolt[a.bolt.length - 1][1]).toBeLessThan(a.cloud[1] - 40);
      } else {
        expect(a.branches).toHaveLength(0);
      }
    }
  });

  it('번쩍임은 치는 순간 가장 밝고, 잦아들어 끝난다', () => {
    const strike = lightningStrike(3, 5, MEADOW_SPAWN);
    expect(strikeFlash(strike, 4.9)).toBe(0);
    expect(strikeFlash(strike, 5)).toBe(1);
    expect(strikeFlash(strike, 5 + LIGHTNING.duration + 0.01)).toBe(0);
    for (const { offset, strength } of strike.pulses) expect(strikeFlash(strike, 5 + offset + 1e-9)).toBeGreaterThanOrEqual(strength - 1e-6);
  });

  it('번개는 정해진 간격으로 치고, 칠 때 초원이 번개 쪽에서 밝아진다', () => {
    const lightning = new Lightning();
    let strikes = 0;
    let last: unknown;
    for (let t = 0; t < 120; t += 1 / 60) {
      lightning.step(t, MEADOW_SPAWN);
      if (lightning.current !== last) {
        strikes++;
        last = lightning.current;
      }
    }
    expect(strikes).toBeGreaterThanOrEqual(120 / LIGHTNING.interval[1] - 1);
    expect(strikes).toBeLessThanOrEqual(120 / LIGHTNING.interval[0] + 1);

    const world = new MeadowWorld();
    const calm = world.environment(1);
    while (world.lightningFlash() < 0.9) world.fixedStep(1 / 60, { direction: [0, 0, 0] });
    const lit = world.environment(1);
    expect(lit.lightColor[0]).toBeGreaterThan(calm.lightColor[0] * 2);
    expect(lit.background[2]).toBeGreaterThan(calm.background[2]);
    const toward = world.lightning.direction(world.player.position)!;
    expect(dot(lit.lightDirection, toward)).toBeGreaterThan(dot(calm.lightDirection, toward));
  });
});

describe('정적', () => {
  const { first, every, length: span } = HUSH;

  it('정한 때에 잦아들었다가 되풀이한다', () => {
    expect(hushLevel(first - 0.1)).toBe(0);
    expect(hushLevel(first + span / 2)).toBe(1);
    expect(hushLevel(first + span + 0.1)).toBe(0);
    expect(hushLevel(first + every + span / 2)).toBe(1);
  });

  it('바람과 거인이 멈추고 번개가 없다가, 끝나는 순간 번개가 친다', () => {
    const world = new MeadowWorld();
    const until = (t: number) => {
      while (world.time < t) world.fixedStep(1 / 60, { direction: [0, 0, 0] });
    };
    until(first + span / 2);
    const wind = world.windFrame(1);
    const phases = world.giants.list.map((g) => g.phase);
    const strike = world.lightning.current;
    expect(wind.strength).toBeCloseTo(0, 6);
    until(first + span - 0.6);
    expect(world.windFrame(1).time).toBeCloseTo(wind.time, 6);
    expect(world.giants.list.map((g) => g.phase)).toEqual(phases);
    expect(world.lightning.current).toBe(strike);
    until(first + span + 0.05);
    expect(world.lightning.current).not.toBe(strike);
  });
});

describe('초원 소리', () => {
  const input = (world: MeadowWorld, speed = 0): SoundInput => ({
    time: world.time, hush: world.hush(), wind: world.windFrame(1), ear: world.player.position, right: [1, 0, 0], speed,
    strike: world.lightning.current, tvs: world.skyTvList(), giants: world.giants.list,
  });

  it('번개 하나에 천둥 하나가 거리만큼 늦게 울리고, 거인의 발소리가 들린다', () => {
    const world = new MeadowWorld();
    const soundscape = new Soundscape();
    let strikes = 0;
    let last: unknown;
    const heard: Record<string, number> = {};
    for (let i = 0; i < 60 * 40; i++) {
      world.fixedStep(1 / 60, { direction: [0, 0, 0] });
      if (world.lightning.current !== last) strikes++;
      last = world.lightning.current;
      for (const event of soundscape.frame(input(world)).events) {
        heard[event.kind] = (heard[event.kind] ?? 0) + 1;
        if (event.kind === 'thunder') expect(event.delay).toBeGreaterThan(0.8);
      }
    }
    expect(heard.thunder).toBe(strikes);
    expect(heard.giantStep).toBeGreaterThan(2);
    expect(heard.footstep).toBeUndefined();
  });

  it('걸으면 보폭마다 발소리가 난다', () => {
    const world = new MeadowWorld();
    const soundscape = new Soundscape();
    let steps = 0;
    for (let i = 0; i < 300; i++) {
      world.fixedStep(1 / 60, { direction: [0, 0, 0] });
      steps += soundscape.frame(input(world, 6)).events.filter((e) => e.kind === 'footstep').length;
    }
    expect(Math.abs(steps - (5 * 6) / SOUNDSCAPE.stride)).toBeLessThanOrEqual(1.5);
  });

  it('오른쪽에 있는 것은 오른쪽에서 들리고, 돌풍은 바람 세기를 넘지 않는다', () => {
    expect(panOf([0, 0, 0], [1, 0, 0], [5, 0, 0])).toBeGreaterThan(0.5);
    expect(panOf([0, 0, 0], [1, 0, 0], [-5, 0, 0])).toBeLessThan(-0.5);
    const wind = { direction: [1, 0] as [number, number], strength: 0.4, gustTravel: 12, time: 0 };
    for (let x = 0; x < 200; x += 7) expect(gustAt(wind, x, 3)).toBeLessThanOrEqual(0.4);
  });

  it('소리 재료가 끊김 없이 이어지고 한도를 넘지 않는다', async () => {
    const { brownNoise, murmur, pinkNoise, rainPatter } = await import('./sound/buffers');
    const rate = 8000;
    for (const [name, data] of Object.entries({ pink: pinkNoise(rate * 2, 11), brown: brownNoise(rate * 2, 23), rain: rainPatter(rate, 2, 120, 37), murmur: murmur(rate, 3, 5) })) {
      const peak = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      expect(peak, name).toBeGreaterThan(0.05);
      expect(peak, name).toBeLessThan(3);
      const widest = data.reduce((m, v, i) => (i ? Math.max(m, Math.abs(v - data[i - 1])) : 0), 0);
      expect(Math.abs(data[0] - data[data.length - 1]), name).toBeLessThanOrEqual(widest + 1e-6);
    }
  });
});

describe('원경의 거인', () => {
  it('거인들이 고리 안에 불규칙하게 놓이고, 서 있는 거인과 걷는 거인이 섞여 있다', () => {
    const giants = createGiants();
    expect(giants).toHaveLength(GIANTS.count);
    expect(createGiants()).toEqual(giants);
    for (const g of giants) {
      const r = Math.hypot(g.x, g.z);
      expect(r).toBeGreaterThanOrEqual(GIANTS.ring[0]);
      expect(r).toBeLessThanOrEqual(giantReach(Math.atan2(g.z, g.x)) + 1e-6);
      expect(g.height).toBeGreaterThanOrEqual(GIANTS.height[0]);
    }
    expect(giants.some((g) => g.walking)).toBe(true);
    expect(giants.some((g) => !g.walking)).toBe(true);
    // 고르게 나뉘지 않았다: 이웃 사이 각도가 서로 다르다.
    const angles = giants.map((g) => Math.atan2(g.z, g.x)).sort((a, b) => a - b);
    const gaps = angles.slice(1).map((a, i) => a - angles[i]);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.2);
  });

  it('걷는 거인은 오래 걸어도 고리 근처에 머물고 플레이어에게 다가오지 않는다', () => {
    const giants = createGiants();
    const player: [number, number, number] = [120, 0, 60];
    let moved = 0;
    for (let i = 0; i < 60 * 600; i++) {
      for (const g of giants) {
        const before = [g.x, g.z];
        stepGiant(g, 1 / 60, i / 60, player);
        moved += Math.hypot(g.x - before[0], g.z - before[1]);
        const r = Math.hypot(g.x, g.z);
        expect(r).toBeGreaterThan(GIANTS.ring[0] - 90);
        expect(r).toBeLessThan(GIANTS.ring[1] + 90);
      }
    }
    expect(moved).toBeGreaterThan(1000);
    for (const g of giants) expect(Math.hypot(g.x - player[0], g.z - player[2])).toBeGreaterThan(GIANTS.keepAway - 40);
    // 10분(36,000걸음)을 흉내 내 혼자서도 3초쯤 걸린다. 전체 테스트를 함께 돌리면 기본 5초를 넘기므로 넉넉히 둔다 (2026-12-03).
  }, 20_000);

  it('디딘 발은 땅의 한 자리에 박혀 있고, 뜬 발은 튀지 않고 다음 자리로 옮겨 간다', () => {
    const giants = createGiants().filter((g) => g.walking);
    const before = giants.map((g) => giantPose(g, 0));
    let steps = 0;
    for (let i = 1; i < 60 * 60; i++) {
      giants.forEach((g, k) => {
        const planted = g.feet.map(({ from, swinging }) => ({ from, swinging }));
        stepGiant(g, 1 / 60, i / 60, [0, 0, 0], giants);
        const pose = giantPose(g, i / 60);
        g.feet.forEach((foot, f) => {
          if (!planted[f].swinging) expect(foot.from).toBe(planted[f].from);
          else if (!foot.swinging) steps++;
          const moved = length(sub(pose.legs[f].ground, before[k].legs[f].ground));
          if (!foot.swinging && !planted[f].swinging) expect(moved).toBe(0);
          expect(moved).toBeLessThan(g.height * 0.006);
          expect(length(sub(pose.legs[f].ankle, before[k].legs[f].ankle))).toBeLessThan(g.height * 0.008);
        });
        expect(length(sub(pose.base, before[k].base))).toBeLessThan(g.height * 0.003);
        before[k] = pose;
      });
    }
    expect(steps).toBeGreaterThan(giants.length * 5);
  });

  it('두 다리의 관절 각을 차례로 굽히면 발목이 제자리에 닿고 발바닥이 땅의 기울기에 붙는다', () => {
    const { hip, knee, ankle, hipSide, ankleSide } = GIANT_JOINTS;
    const giants = createGiants();
    for (let i = 0; i < 60 * 30; i++) {
      for (const g of giants) stepGiant(g, 1 / 60, i / 60, [0, 0, 0], giants);
      if (i % 20) continue;
      for (const g of giants) {
        const pose = giantPose(g, i / 60);
        const girth = giantGirth(pose.seed);
        pose.legs.forEach((leg, f) => {
          const { side } = g.feet[f];
          // 정점 셰이더와 같은 차례: 무릎 → 엉덩이(앞뒤, 옆)
          let p: Vec3 = [side * (ankleSide - hipSide) * girth, ankle - knee, 0];
          p = bendPitch(p, -leg.knee);
          p = bendRoll(bendPitch([p[0], p[1] + knee - hip, p[2]], leg.hip), leg.spread);
          const world = add(pose.base, quatRotateVec3(pose.rotation, scale([p[0] + side * hipSide * girth, p[1] + hip, p[2]], g.height)));
          expect(length(sub(world, leg.ankle)) / g.height).toBeLessThan(0.004);
          expect(leg.knee).toBeGreaterThanOrEqual(0);
          expect(Math.abs(leg.spread)).toBeLessThan(0.35);
          const cycle = footCycle(g.phase, side);
          if (g.walking && (cycle < 0.15 || cycle > 0.35)) return;
          let up = bendPitch(bendRoll([0, 1, 0], leg.footRoll), leg.footPitch);
          up = quatRotateVec3(pose.rotation, bendRoll(bendPitch(up, leg.hip - leg.knee), leg.spread));
          // 선 거인은 비탈에서도 발바닥을 다 붙이고 선다
          if (g.walking) expect(leg.footPitch).toBeLessThan(GIANT_GAIT.ankleLimit + 0.03);
          else expect(leg.toe).toBe(0);
          if (leg.toe > 0.001) {
            // 발목이 더 굽지 못할 때만 뒤꿈치를 든다
            expect(leg.footPitch).toBeGreaterThan(GIANT_GAIT.ankleLimit - 0.03);
          } else {
            const e = 0.035 * g.height;
            const { x, z } = g.feet[f].from;
            expect(Math.abs(dot(up, normalize(sub(meadowPoint(x + e, z), meadowPoint(x - e, z)))))).toBeLessThan(0.04);
            expect(Math.abs(dot(up, normalize(sub(meadowPoint(x, z + e), meadowPoint(x, z - e)))))).toBeLessThan(0.04);
          }
          expect(leg.contact).toBe(1);
        });
      }
    }
  });

  it('거인의 몸 메시는 키 1에 구멍 없이 닫혀 있고 겉을 바깥으로 둔다', () => {
    const { positions, normals, indices } = giantBodyArrays(0.01);
    const ys = positions.filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBeCloseTo(0, 1);
    expect(Math.max(...ys)).toBeCloseTo(1, 1);
    // 모서리마다 반대 방향의 짝이 있다
    const edges = new Map<string, number>();
    let outward = 0;
    for (let t = 0; t < indices.length; t += 3) {
      const tri = [indices[t], indices[t + 1], indices[t + 2]];
      const [a, b, c] = tri.map((v): Vec3 => [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]]);
      const n: Vec3 = [normals[tri[0] * 3], normals[tri[0] * 3 + 1], normals[tri[0] * 3 + 2]];
      const [u, v] = [sub(b, a), sub(c, a)];
      if (u[0] * (v[1] * n[2] - v[2] * n[1]) - u[1] * (v[0] * n[2] - v[2] * n[0]) + u[2] * (v[0] * n[1] - v[1] * n[0]) > 0) outward++;
      for (let e = 0; e < 3; e++) {
        const [from, to] = [tri[e], tri[(e + 1) % 3]];
        const key = from < to ? `${from},${to}` : `${to},${from}`;
        edges.set(key, (edges.get(key) ?? 0) + (from < to ? 1 : -1));
      }
    }
    expect([...edges.values()].every((v) => v === 0)).toBe(true);
    expect(outward / (indices.length / 3)).toBeGreaterThan(0.95);
  });
});

describe('1인칭 카메라', () => {
  /** 몸이 서 있는 땅(몸 중심에서 충돌 구 반지름만큼 아래)에서 눈까지의 높이 */
  const eyeAboveGround = (eye: Vec3, body: Vec3) => length(sub(eye, MEADOW_CENTER)) - (length(sub(body, MEADOW_CENTER)) - PLAYER_RADIUS);

  it('눈이 땅에서 사람 눈 높이에 있다', () => {
    const world = new MeadowWorld();
    const camera = new FirstPersonCamera(world.player.position, MEADOW_CENTER, PLAYER_RADIUS);
    expect(eyeAboveGround(camera.position, world.player.position)).toBeCloseTo(FIRST_PERSON.eyeHeight, 1);
    expect(camera.view.fovY).toBeCloseTo((FIRST_PERSON.fovDegrees * Math.PI) / 180, 6);
  });

  it('위아래로 보는 각이 막혀 있고, 마우스를 아래로 움직이면 아래를 본다', () => {
    const camera = new FirstPersonCamera(MEADOW_SPAWN, MEADOW_CENTER, PLAYER_RADIUS);
    const up = normalize(sub(MEADOW_SPAWN, MEADOW_CENTER));
    camera.applyLook(0, 100);
    expect(dot(camera.look, up)).toBeLessThan(0);
    camera.applyLook(0, -100000);
    expect(camera.pitch).toBeCloseTo(FIRST_PERSON.maxPitch, 6);
    // 좌우로 돌아도 진행 방향은 땅에 접한다.
    camera.applyLook(500, 0);
    expect(dot(camera.forward, up)).toBeCloseTo(0, 6);
  });

  it('몸을 따라가며 높이는 부드럽게 맞춘다', () => {
    const camera = new FirstPersonCamera(MEADOW_SPAWN, MEADOW_CENTER, PLAYER_RADIUS);
    const body = meadowPoint(20, -10, PLAYER_RADIUS);
    camera.follow(body, 1 / 60);
    // 수평 자리는 바로 옮긴다.
    const dir = normalize(sub(camera.position, MEADOW_CENTER));
    expect(dot(dir, normalize(sub(body, MEADOW_CENTER)))).toBeCloseTo(1, 9);
    for (let i = 0; i < 120; i++) camera.follow(body, 1 / 60);
    expect(eyeAboveGround(camera.position, body)).toBeCloseTo(FIRST_PERSON.eyeHeight, 2);
  });
});

describe('캠코더 화면', () => {
  it('녹화 시간을 HH:MM:SS로 센다', () => {
    expect(formatTimecode(0)).toBe('00:00:00');
    expect(formatTimecode(4.9)).toBe('00:00:04');
    expect(formatTimecode(61)).toBe('00:01:01');
    expect(formatTimecode(3 * 3600 + 25 * 60 + 7.5)).toBe('03:25:07');
    expect(formatTimecode(-3)).toBe('00:00:00');
    expect(formatTimecode(100 * 3600 + 2)).toBe('00:00:02');
  });

  it('REC 점은 한 주기의 앞 절반에 켜진다', () => {
    const b = CAMCORDER.blinkSeconds;
    expect(recDotOn(0)).toBe(true);
    expect(recDotOn(b * 0.4)).toBe(true);
    expect(recDotOn(b * 0.6)).toBe(false);
    expect(recDotOn(b * 7.2)).toBe(true);
  });

  it('HUD 글자 칸은 화면 크기와 상관없이 모서리 테 안에 있다', () => {
    for (const [width, height] of [[1280, 720], [1920, 1080], [390, 844], [2560, 1080]]) {
      const unit = hudUnit(width, height);
      const w = width / unit;
      const h = height / unit;
      // 기준 화면보다 작아지지 않는다.
      expect(w).toBeGreaterThanOrEqual(CAMCORDER.designSize[0] - 1e-6);
      expect(h).toBeGreaterThanOrEqual(CAMCORDER.designSize[1] - 1e-6);
      const m = CAMCORDER.margin;
      for (const [x, y, rw, rh] of Object.values(hudTextRects(w, h))) {
        expect(x).toBeGreaterThan(m);
        expect(y).toBeGreaterThan(m);
        expect(x + rw).toBeLessThan(w - m);
        expect(y + rh).toBeLessThan(h - m);
      }
    }
  });
});

describe('초원 스크린 패스', () => {
  it('맺힌 방울은 큰 겹일수록 자주 켜지고, 켜질 확률이 1을 넘지 않는다', () => {
    const { layers, chance } = TUNED.wetLens;
    for (let r = 1; r <= layers; r++) {
      const p = (layers + 1 - r) * chance;
      expect(p).toBeGreaterThan(0);
      expect(p).toBeLessThanOrEqual(1);
    }
  });

  it('빗방울 노이즈 난수가 엔진 난수와 같은 식이라 예전 빗방울 무늬와 같다', () => {
    const a = createPassRandom(2017);
    const b = createRandom(2017);
    for (let i = 0; i < 16; i++) expect(a()).toBe(b());
  });

  it('필름 룩의 주사선 단위가 예전 HUD 단위와 같다', () => {
    for (const [w, h] of [[1280, 720], [1920, 1080], [390, 844], [2560, 1080]]) {
      expect(filmLookUnit(w, h, TUNED.filmLook.scanlineHeight)).toBeCloseTo(hudUnit(w, h), 9);
    }
  });
});

describe('초원 튜닝', () => {
  it('저장된 tuning.json이 스키마와 맞는다', () => {
    expect(MEADOW_TUNING.problems).toEqual([]);
  });
});

describe('초원 gpu 길', () => {
  it('조각마다 그림을 짓고, 프레임 값을 재질·인스턴스로 옮긴다 (번개가 치면 줄기를 짓는다)', async () => {
    const { RenderContext } = await import('../../lib/render');
    const { fakeGpu } = await import('../../lib/render/testing/fakeGpu');
    const { InstanceSet, Mesh } = await import('../../lib/scene');
    const { MeadowGpuScene } = await import('./graphics/gpu/meadowGpuScene');
    const { meadowFrameInput } = await import('.');
    const { GRASS_RINGS } = await import('./graphics/look');
    const { MEADOW_GROUND_COLOR } = await import('./world');
    const render = new RenderContext(fakeGpu().gpu, { onError: (e) => { throw e; } });
    const scene = new MeadowGpuScene(render, MEADOW_GROUND_COLOR);
    const world = new MeadowWorld();
    for (let i = 0; i < 4000 && !(world.lightning.current && world.lightningFlash() > 0.3); i++) world.fixedStep(1 / 60, { direction: [0, 0, 0] });
    const input = meadowFrameInput(world, 1);
    const view = { camera: { position: [0, 1.7, 0] as Vec3, target: [0, 1.7, -1] as Vec3, up: [0, 1, 0] as Vec3, fovY: 1, near: 0.05, far: 400 }, environment: world.environment(1) };
    scene.sync(input, view, 720);
    const meshes = new Map<string, InstanceType<typeof Mesh>>();
    const sets = new Map<string, InstanceType<typeof InstanceSet>>();
    scene.scene.traverse((n) => {
      if (n instanceof Mesh) meshes.set(n.name, n);
      if (n instanceof InstanceSet) sets.set(n.name, n);
    });
    GRASS_RINGS.forEach((ring, i) => expect(meshes.get(`meadow-grass-${i}`)?.instanceCount).toBe(ring.size * ring.size));
    expect(meshes.get('meadow-rain')?.instanceCount).toBe(RAIN.count);
    expect(sets.get('meadow-sky-tv')?.count).toBe(input.tvs.length);
    expect(sets.get('meadow-sky-tv-string')?.count).toBe(input.tvs.filter((t) => !t.fallen).length);
    expect(input.giants).toHaveLength(GIANTS.count);
    for (const { legs, rotation, base } of input.giants) expect([...base, ...rotation, ...legs.flatMap((l) => [l.hip, l.spread, l.knee, l.footPitch, l.footRoll, l.footYaw])].every(Number.isFinite)).toBe(true);
    expect(input.strike).toBeDefined();
    const bolt = meshes.get('meadow-bolt')!;
    expect(bolt.geometry.hasAttribute('uv1')).toBe(input.strike!.bolt.length > 0);
    // 텔레비전 둘째 인스턴스: 크기에 자라는 몫을 곱하고, 사원수·몸통 색 몫·위상을 담는다
    const tvSet = sets.get('meadow-sky-tv')!;
    const tv = input.tvs[1];
    const at = tvSet.stride + tvSet.offsetOf('instanceTag');
    expect([...tvSet.data.subarray(at, at + 2)]).toEqual([Math.fround(tv.tint), Math.fround(tv.phase)]);
    scene.dispose();
  });
});
