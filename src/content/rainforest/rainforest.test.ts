import { describe, expect, it } from 'vitest';
import { FOREST_MATERIALS } from './graphics/gpu/forestMaterial';
import { PERSON_AT } from './graphics/gpu/forestGpuScene';
import { FOREST_TUNING } from './tuning';
import { FOREST_RIGHT, hull } from './objects/plants';
import { clampCamera, forestView, LIMITS, startCamera, WIDEST } from './index';

describe('우림 물가', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(FOREST_TUNING.problems).toEqual([]);
  });

  it('재질 값 이름이 겹치지 않는다', () => {
    for (const type of FOREST_MATERIALS) {
      const names = type.params.map((p) => p.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('사람은 숲 가장자리 밖에 앉고 시작 카메라는 숲을 마주 본다', () => {
    expect(PERSON_AT[0]).toBeLessThan(-31);
    const camera = startCamera();
    expect(camera.pitch).toBeGreaterThan(0);
  });

  it('오른쪽 끝까지 돌려도 숲이 끊긴 자리가 화면에 들지 않는다', () => {
    for (const aspect of [0.46, 1.6, 16 / 9, WIDEST, 3.6]) {
      for (const pitch of LIMITS.pitch) for (const x of LIMITS.x) for (const z of LIMITS.z) {
        const camera = startCamera();
        camera.position = [x, 1.5, z];
        camera.yaw = -9;
        camera.pitch = pitch;
        clampCamera(camera);
        const { fovY } = forestView(camera, 1, 0, aspect).camera;
        const look = camera.look, right = camera.right;
        const half = Math.tan(fovY / 2);
        // 숲 끝(맨 뒤 층)의 밑동부터 꼭대기까지, 물 밑 비침까지 모두 화면 오른쪽 밖에 있어야 한다
        for (let y = -hull(FOREST_RIGHT) * 1.3; y <= hull(FOREST_RIGHT) * 1.3; y += 4) {
          const d = [FOREST_RIGHT - 4 - x, y - 1.5, -61 - z];
          const depth = d[0] * look[0] + d[1] * look[1] + d[2] * look[2];
          const side = d[0] * right[0] + d[2] * right[2];
          // 위아래로 화면 밖이면 보이지 않는다
          const up = d[1] * Math.cos(camera.pitch) - (d[0] * -Math.sin(camera.yaw) - d[2] * Math.cos(camera.yaw)) * Math.sin(camera.pitch);
          if (Math.abs(up) > half * depth) continue;
          expect(side).toBeGreaterThan(half * aspect * depth);
        }
      }
    }
  });
});
