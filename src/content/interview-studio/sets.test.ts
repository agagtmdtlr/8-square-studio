import { describe, expect, it } from 'vitest';
import type { Geometry } from '../../lib/geometry';
import { cross, dot, length, normalize, sub, type Vec3 } from '../../lib/math/math';
import { FRAME_ASPECT, rayThrough, SHOTS, shotView, type ShotName, type Subject } from './shots';
import { Director } from './director';
import * as pieces from './setPieces';
import { backdropPoint, FLOOR_LAMP, PAPER, ROOM, STILL, SUBJECT_GUESS } from './layout';
import { LIGHT_MODES, lampPosition } from './lighting';
import { lampLit, PRACTICALS, SETS, Stage } from './sets';
import { TUNED, tunedLight } from './tuning';

const subject: Subject = { eye: SUBJECT_GUESS.eye, head: SUBJECT_GUESS.head, hands: SUBJECT_GUESS.hands };
const GROUPS: Readonly<Record<string, readonly Geometry[]>> = {
  black: [pieces.drape()],
  study: [pieces.walls(false), pieces.studyStructure(), pieces.studyProps(), pieces.lampShade()],
  window: [pieces.walls(true), pieces.windowStructure(), pieces.curtains(), pieces.windowProps(), ...Object.values(pieces.views())],
  bare: [pieces.brickWalls(), pieces.mortar(), pieces.bareProps(), pieces.bareGear()],
};

const view = (index: number) => {
  const d = new Director((name: ShotName) => TUNED[name], () => subject);
  d.select(index, false);
  return shotView(d.shot, d.anchor, subject.eye[1], FRAME_ASPECT, 0.1, 30);
};

describe('인터뷰 스튜디오 배경', () => {
  it('다섯을 차례로 돌고 Shift면 거꾸로 돈다. 스탠드는 소품을 치우지 않은 서재에만 선다', () => {
    const stage = new Stage();
    const seen = SETS.map(() => (stage.next(), stage.set.key));
    expect(seen).toEqual(['black', 'study', 'window', 'bare', 'paper']);
    stage.next(-1);
    expect(stage.set.key).toBe('bare');
    expect(stage.lamp).toBe(false);
    stage.next(-1);
    stage.next(-1);
    expect(stage.lamp).toBe(true);
    stage.props = false;
    expect(stage.lamp).toBe(false);
  });

  it('고른 배경이 오기 전에는 앞의 배경이 그대로 서 있고, 아무것도 서지 않았으면 고른 것을 기다린다', () => {
    const stage = new Stage();
    stage.next();
    stage.settle(false);
    expect(stage.standing.key).toBe('black');
    stage.settle(true);
    stage.next();
    stage.settle(false);
    expect([stage.set.key, stage.standing.key, stage.lamp]).toEqual(['study', 'black', false]);
    stage.settle(true);
    expect([stage.standing.key, stage.lamp]).toEqual(['study', true]);
  });

  it('배경마다 무겁지 않고, 방 밖으로 나가지 않는다', () => {
    for (const [name, group] of Object.entries(GROUPS)) {
      expect(group.reduce((n, g) => n + g.drawCount / 3, 0), name).toBeLessThan(170_000);
      for (const g of group) {
        const p = g.attribute('position').array;
        for (let i = 0; i < p.length; i += 3) {
          if (!(p[i] > ROOM.side - 0.01 && p[i + 2] > ROOM.back - 0.01 && p[i + 1] > -0.05 && p[i + 1] < ROOM.height + 0.2)) throw new Error(`${name}: ${p[i]}, ${p[i + 1]}, ${p[i + 2]}`);
        }
      }
    }
  });

  it('벽은 종이와 같은 곳까지 둘러 어느 카메라에서도 끝이 보이지 않는다', () => {
    const p = GROUPS.study[0].attribute('position').array;
    let [right, front, top] = [0, 0, 0];
    for (let i = 0; i < p.length; i += 3) [right, front, top] = [Math.max(right, p[i]), Math.max(front, p[i + 2]), Math.max(top, p[i + 1])];
    expect(right).toBeGreaterThan(PAPER.right - 0.02);
    expect(front).toBeGreaterThan(PAPER.front - 0.02);
    expect(top).toBeGreaterThan(PAPER.height - 0.02);
  });

  it('스탠드 갓은 어느 카메라에서도 머리 뒤에 겹치지 않는다', () => {
    const lamp: Vec3 = [FLOOR_LAMP.x, (FLOOR_LAMP.low + FLOOR_LAMP.high) / 2, FLOOR_LAMP.z];
    SHOTS.forEach((info, i) => {
      if (info.gear || info.anchor === 'hands') return;
      const { position } = view(i);
      const [a, b] = [sub(subject.eye, position), sub(lamp, position)];
      // 머리와 갓의 반지름만큼은 떨어져 보인다
      const apart = Math.atan2(length(cross(a, b)), dot(a, b));
      expect(apart, info.title).toBeGreaterThan(0.12 / length(a) + 0.2 / length(b));
    });
  });

  it('창가 방의 창은 옆모습 카메라의 화면 안에 든다', () => {
    const camera = view(SHOTS.findIndex((s) => s.key === 'profile'));
    const { side } = pieces.WINDOWS;
    const at: Vec3 = [PAPER.side, (side.low + side.high) / 2 - 0.3, (side.from + side.to) / 2];
    const ray = normalize(sub(at, camera.position));
    const middle = normalize(rayThrough(camera, FRAME_ASPECT, 0.5, 0.5));
    expect(dot(ray, middle)).toBeGreaterThan(Math.cos((9 * Math.PI) / 180));
  });

  it('켜진 스탠드가 더 밝으면 배경등이 그 자리로 가고, 배경을 옮기면 따라간다. 밝은 배경등은 그대로 둔다', () => {
    const { eye } = subject;
    const evening = lampLit(tunedLight('evening'), PRACTICALS.evening.lamp, eye, STILL);
    const [x, , z] = lampPosition(evening.lamps.back, eye);
    expect([x, z].map((v) => +v.toFixed(3))).toEqual([FLOOR_LAMP.x, FLOOR_LAMP.z]);
    const moved = { x: 0.5, z: 0.2, turn: 10 };
    const [mx, , mz] = lampPosition(lampLit(tunedLight('evening'), 1, eye, moved).lamps.back, eye);
    const goal = backdropPoint([FLOOR_LAMP.x, 0, FLOOR_LAMP.z], moved);
    expect(mx).toBeCloseTo(goal[0], 5);
    expect(mz).toBeCloseTo(goal[2], 5);
    for (const mode of ['silhouette', 'bright', 'overhead'] as const) expect(lampLit(tunedLight(mode), PRACTICALS[mode].lamp, eye, STILL)).toEqual(tunedLight(mode));
    expect(Object.keys(PRACTICALS)).toEqual(LIGHT_MODES.map((m) => m.key));
  });
});
