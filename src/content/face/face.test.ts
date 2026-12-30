import { describe, expect, it } from 'vitest';
import { FaceDeformer } from './deform';
import { FaceMotion, headMatrix } from './motion';
import { buildFace, depthField, edgesAt, EYES, turnWeight } from './shape';
import { FACE_TUNING, TUNED } from './tuning';

const DT = 1 / 120;
const seeded = (seed = 1) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const run = (motion: FaceMotion, seconds: number) => {
  for (let i = 0; i < seconds / DT; i++) motion.step(DT, TUNED.motion);
};

describe('모양', () => {
  const depth = depthField();

  it('코끝이 가장 앞이고 귀와 목은 뒤다', () => {
    expect(depth(510, 497)).toBeGreaterThan(depth(510, 350));
    expect(depth(510, 497)).toBeGreaterThan(depth(510, 665));
    expect(depth(290, 420)).toBeLessThan(depth(400, 480) - 100);
    expect(depth(510, 750)).toBeLessThan(depth(510, 665) - 80);
  });

  it('메시는 윤곽 둘레만 남고 앞을 본다', () => {
    const face = new FaceDeformer(buildFace());
    const { mesh } = face;
    face.update(new FaceMotion(seeded()), TUNED.motion.pullRadius);
    expect(face.position.every(Number.isFinite)).toBe(true);
    for (const i of mesh.index) {
      const row = mesh.uv[i * 2 + 1] * 1024;
      // 정수리와 어깨는 끝선이 비스듬해 한 칸 차이가 크다
      const slack = row > 110 && row < 660 ? 30 : 120;
      const [l, r] = edgesAt(row);
      expect(mesh.uv[i * 2] * 1024).toBeGreaterThan(l - slack);
      expect(mesh.uv[i * 2] * 1024).toBeLessThan(r + slack);
      expect(face.normal[i * 3 + 2]).toBeGreaterThan(0);
    }
  });

  it('눈꺼풀 선은 위가 아래보다 위에 있고 왼쪽에서 오른쪽으로 간다', () => {
    expect(EYES[0].lids.length).toBe(EYES[1].lids.length);
    for (const { lids } of EYES) {
      lids.forEach(([x, up, low], i) => {
        expect(up).toBeLessThan(low);
        if (i > 0) expect(x).toBeGreaterThan(lids[i - 1][0]);
      });
    }
  });

  it('머리는 다 돌고 어깨는 돌지 않는다', () => {
    expect(turnWeight(400)).toBe(1);
    expect(turnWeight(900)).toBe(0);
  });
});

describe('움직임', () => {
  it('가리키는 쪽으로 눈이 먼저, 고개가 나중에 간다', () => {
    const motion = new FaceMotion(seeded());
    motion.lookAt(1, 0);
    run(motion, 0.1);
    expect(motion.eyeYaw).toBeGreaterThan(motion.yaw);
    run(motion, 2);
    expect(motion.yaw).toBeCloseTo(TUNED.motion.headYaw, 2);
    // +yaw는 화면 오른쪽: 앞을 보던 코가 오른쪽으로 간다
    const m = headMatrix(motion.yaw, 0, 0);
    expect(m[2]).toBeGreaterThan(0);
    // +pitch는 위쪽
    expect(headMatrix(0, 0.2, 0)[5]).toBeGreaterThan(0);
  });

  it('깜빡이면 감았다가 다시 뜬다', () => {
    const motion = new FaceMotion(seeded());
    motion.blinkNow();
    let most = 0;
    for (let i = 0; i < 40; i++) {
      motion.step(DT, TUNED.motion);
      most = Math.max(most, motion.blink);
    }
    expect(most).toBeGreaterThan(0.95);
    expect(motion.blink).toBe(0);
  });

  it('당긴 살은 끝을 넘지 않고, 놓으면 출렁이다 제자리로 온다', () => {
    const motion = new FaceMotion(seeded());
    motion.take([0.5, 0, 1]);
    motion.hold = [3, 0, 0];
    run(motion, 1);
    expect(motion.pull[0]).toBeGreaterThan(0.2);
    expect(motion.pull[0]).toBeLessThanOrEqual(TUNED.motion.pullLimit * 1.01);
    motion.release();
    run(motion, 0.1);
    expect(motion.pull[0]).toBeLessThan(0.05);
    run(motion, 4);
    expect(Math.hypot(...motion.pull)).toBeLessThan(1e-3);
  });

  it('광선이 얼굴에 닿으면 앞쪽 꼭짓점을, 배경이면 -1을 준다', () => {
    const face = new FaceDeformer(buildFace());
    expect(face.pick([0, -0.4, 11], [0, 0, -1])).toBeGreaterThanOrEqual(0);
    expect(face.pick([3, 1, 11], [0, 0, -1])).toBe(-1);
  });
});

describe('튜닝과 재질', () => {
  it('값 파일이 페이지와 맞는다', () => {
    expect(FACE_TUNING.problems).toEqual([]);
  });

  it('셰이더가 재질 값을 모두 읽고 GPU 없는 WGSL 검사를 통과한다', async () => {
    const { FACE_TYPES } = await import('./graphics/gpu/faceTypes');
    const { assembleShader, MaterialRegistry, ShaderLibrary } = await import('../../lib/render');
    const { SHARED_CHUNKS } = await import('../../lib/shading/wgsl/install');
    const { lintWgsl } = await import('../../lib/render/testing/wgslLint');
    const library = new ShaderLibrary();
    for (const chunk of SHARED_CHUNKS) library.register(chunk, true);
    const registry = new MaterialRegistry();
    const stream = {
      stride: 32,
      attributes: [
        { semantic: 'position', format: 'float32x3', offset: 0 },
        { semantic: 'normal', format: 'float32x3', offset: 12 },
        { semantic: 'uv', format: 'float32x2', offset: 24 },
      ],
    } as const;
    for (const type of FACE_TYPES) {
      for (const { name } of type.params) expect(type.shader).toContain(`material.${name}`);
      const entry = registry.register(type);
      for (const flavor of ['color', 'depth'] as const) {
        expect(lintWgsl(assembleShader({ entry, streams: [stream], defines: [], library, flavor })), `${type.name} ${flavor}`).toEqual([]);
      }
    }
  });
});
