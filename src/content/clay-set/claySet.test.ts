import { describe, expect, it } from 'vitest';
import { OrbitCamera } from '../../lib/camera/orbitCamera';
import { length, lerp, mat4LookAt, mat4Multiply, mat4PerspectiveZO, sub, type Vec3 } from '../../lib/math/math';
import { hitBox, hitSphere, LAMP, Lamp, lampHead, lampJoints, lowestElevation, type Project } from './lamp';
import { DESK_Y, SET, WALL_Z, YOUTH_BOX } from './layout';
import { clayBall, clayBox, clayLeaf, clayRoll, clayTurned, donut, rugCoil, sleepingCat } from './shapes';
import { CLAY_SET_TUNING } from './tuning';

/** 갓이 갈 수 있는 자리들 */
const spots = Array.from({ length: 25 }, (_, i) => LAMP.azimuth[0] + ((LAMP.azimuth[1] - LAMP.azimuth[0]) * i) / 24).flatMap((a) =>
  [0, 0.25, 0.5, 0.75, 1].map((t) => [a, lowestElevation(a) + (LAMP.elevation[1] - lowestElevation(a)) * t] as const),
);

const projectFrom = (yaw: number, pitch: number): Project => {
  const v = new OrbitCamera({ target: [0, 0.93, 0], distance: 7.4, yaw, pitch }).view(26, 0.4, 40);
  const m = mat4Multiply(mat4PerspectiveZO(v.fovY, 1.6, v.near, v.far), mat4LookAt(v.position, v.target, v.up));
  return ([x, y, z]) => {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w];
  };
};

describe('점토 촬영장', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(CLAY_SET_TUNING.problems).toEqual([]);
  });

  it('작업등이 어디로 가도 두 팔이 닿고, 팔이 책상·벽·청년을 뚫지 않는다', () => {
    for (const [a, e] of spots) {
      const { shoulder, elbow, neck } = lampJoints(lampHead(a, e));
      const where = `${a.toFixed(2)} ${e.toFixed(2)}`;
      expect(length(sub(elbow, shoulder)), where).toBeCloseTo(LAMP.arm, 5);
      expect(length(sub(neck, elbow)), where).toBeCloseTo(LAMP.arm, 5);
      for (const [from, to] of [[shoulder, elbow], [elbow, neck]] as [Vec3, Vec3][])
        for (let i = 0; i <= 40; i++) {
          const p = lerp(from, to, i / 40);
          expect(p[1], where).toBeGreaterThan(DESK_Y);
          expect(Math.abs(p[0]) < SET.width / 2 && p[1] < SET.height && Math.abs(p[2] - WALL_Z) < 0.08, `벽 ${where}`).toBe(false);
          expect(p.every((v, k) => v > YOUTH_BOX[0][k] && v < YOUTH_BOX[1][k]), `청년 ${where}`).toBe(false);
        }
    }
  });

  it('갓을 끌면 포인터 밑으로 따라오고, 갈 수 없는 곳이면 범위 안에서 멈춘다', () => {
    for (const [yaw, pitch] of [[0.2, 0.13], [-0.7, 0.3], [0.9, 0.1]]) {
      const project = projectFrom(yaw, pitch);
      const lamp = new Lamp(-0.95, 0.62);
      const [x, y] = project(lamp.head);
      lamp.grab(x + 0.02, y - 0.01, project);
      const goal = project(lampHead(-0.6, 0.9));
      for (let i = 1; i <= 20; i++) lamp.drag(x + 0.02 + ((goal[0] - x) * i) / 20, y - 0.01 + ((goal[1] - y) * i) / 20, project);
      for (let i = 0; i < 120; i++) lamp.step(1 / 60);
      const now = project(lamp.head);
      expect(Math.hypot(now[0] - goal[0], now[1] - goal[1]), `${yaw}`).toBeLessThan(0.02);
      lamp.drag(9, -9, project);
      for (let i = 0; i < 200; i++) lamp.step(1 / 60);
      expect(lamp.azimuth).toBeLessThanOrEqual(LAMP.azimuth[1] + 1e-9);
      expect(lamp.elevation).toBeGreaterThanOrEqual(lowestElevation(lamp.azimuth) - 1e-9);
      expect(Number.isFinite(lamp.azimuth + lamp.elevation)).toBe(true);
      expect(lamp.step(1 / 60)).toBe(false);
    }
  });

  it('시선이 닿는 거리를 잰다', () => {
    expect(hitSphere([0, 0, 5], [0, 0, -1], [0, 0, 0], 1)).toBeCloseTo(4);
    expect(hitSphere([0, 0, 5], [0, 0, 1], [0, 0, 0], 1)).toBeNull();
    expect(hitBox([0, 0.5, 5], [0, 0, -1], ...YOUTH_BOX)).toBeCloseTo(4.38);
    expect(hitBox([3, 0.5, 5], [0, 0, -1], ...YOUTH_BOX)).toBeNull();
  });

  it('점토 모양은 모두 유한하고 법선 길이가 1이다', () => {
    const cat = sleepingCat();
    const ring = donut(0.075, 0.042, 1);
    const all = [clayBox(1, 0.2, 0.5, 0.03, 1), clayBall(0.2, [1, 1, 1], 2), clayRoll([[0, 0, 0], [0, 1, 0]], 0.02, 3), clayLeaf(0.3, 0.2, -0.3, 4), clayTurned([[0, 0], [0.2, 0], [0.2, 0.3], [0, 0.3]], 5), rugCoil(0, 3.3, 0.06, 6), cat.fur, cat.cream, cat.dark, ring.dough, ring.icing];
    all.forEach((g, k) => {
      const p = g.attribute('position').array;
      const n = g.attribute('normal').array;
      let bad = 0;
      for (let i = 0; i < p.length; i += 3) if (!Number.isFinite(p[i] + p[i + 1] + p[i + 2]) || Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - 1) > 0.01) bad++;
      expect(bad / (p.length / 3), `${k}`).toBeLessThan(0.002);
    });
  });
});
