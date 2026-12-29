import { describe, expect, it } from 'vitest';
import { Director } from '../../src/content/interview-studio/director.ts';
import { PAPER, ROOM, SUBJECT_GUESS } from '../../src/content/interview-studio/layout.ts';
import { FRAME_ASPECT, rayThrough, SHOTS, shotView } from '../../src/content/interview-studio/shots.ts';
import { TUNED } from '../../src/content/interview-studio/tuning.ts';
import { dot, normalize, sub } from '../../src/lib/math/math.ts';
import * as pieces from './setPieces.ts';

const GROUPS = {
  black: [pieces.drape()],
  study: [pieces.walls(false), pieces.studyStructure(), pieces.studyProps(), pieces.lampShade()],
  window: [pieces.walls(true), pieces.windowStructure(), pieces.curtains(), pieces.windowProps(), ...Object.values(pieces.views())],
  bare: [pieces.brickWalls(), pieces.mortar(), pieces.bareProps(), pieces.bareGear()],
};

const view = (index) => {
  const d = new Director((name) => TUNED[name], () => SUBJECT_GUESS);
  d.select(index, false);
  return shotView(d.shot, d.anchor, SUBJECT_GUESS.eye[1], FRAME_ASPECT, 0.1, 30);
};

describe('인터뷰 스튜디오 배경의 모양', () => {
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

  it('창가 방의 창은 옆모습 카메라의 화면 안에 든다', () => {
    const camera = view(SHOTS.findIndex((s) => s.key === 'profile'));
    const { side } = pieces.WINDOWS;
    const at = [PAPER.side, (side.low + side.high) / 2 - 0.3, (side.from + side.to) / 2];
    const ray = normalize(sub(at, camera.position));
    const middle = normalize(rayThrough(camera, FRAME_ASPECT, 0.5, 0.5));
    expect(dot(ray, middle)).toBeGreaterThan(Math.cos((9 * Math.PI) / 180));
  });
});
