import { describe, expect, it } from 'vitest';
import { CLOTH_TIES, clothSimWgsl } from './graphics/gpu/clothSim.wgsl';
import { CLOTH_OPTIONS, ClothShape, gridIndex, HAND, layOutCloth } from './objects/cloth';
import { Hand } from './objects/hand';
import { HOLO_TUNING } from './tuning';

const DT = 1 / 120;

// 천이 실제로 구겨지고 펴지는지는 GPU가 있어야 볼 수 있다: tools/gpu/holoCloth.gpucheck.ts
describe('천', () => {
  it('한꺼번에 푸는 제약 묶음은 점을 나눠 쓰지 않고, 묶음을 모으면 빠진 제약이 없다', () => {
    const n = CLOTH_OPTIONS.count;
    const inside = ([i, j]: readonly number[]) => i < n && j < n;
    let total = 0;
    for (const t of CLOTH_TIES) {
      const used = new Set<number>();
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          if (Math.floor([i, j][t.axis] / t.run) % 2 !== t.color) continue;
          const ends = [t.from, t.to].map(([di, dj]) => [i + di, j + dj]);
          if (!ends.every(inside)) continue;
          total++;
          for (const [x, z] of ends) {
            expect(used.has(z * n + x)).toBe(false);
            used.add(z * n + x);
          }
        }
      }
    }
    expect(total).toBe(2 * n * (n - 1) + 2 * (n - 1) ** 2 + 2 * n * (n - 2) + 2 * n * (n - 4));
  });

  it('시뮬레이션 셰이더가 GPU 없는 WGSL 검사를 통과한다', async () => {
    const { lintWgsl } = await import('../../lib/render/testing/wgslLint');
    expect(lintWgsl(clothSimWgsl(CLOTH_OPTIONS))).toEqual([]);
  });

  it('점 수가 8의 배수가 아니면 알린다 (굽힘을 여덟 칸씩 갈라 푼다)', () => {
    expect(() => new ClothShape({ ...CLOTH_OPTIONS, count: 60 })).toThrow('8의 배수');
  });

  it('광선이 천 위 가리킨 자리에 닿는다', () => {
    const cloth = new ClothShape();
    const hit = cloth.raycast([0.3, 2, 0.4], [0, -1, 0]);
    expect(hit!.point[0]).toBeCloseTo(0.3, 5);
    expect(Math.abs(hit!.point[1] - 0.03)).toBeLessThan(0.03);
    expect(cloth.raycast([0, 2, 0], [0, 1, 0])).toBeNull();
    expect(cloth.raycast([5, 2, 0], [0, -1, 0])).toBeNull();
  });

  it('읽어 온 자리에서 움직인 거리와 옮겨 간 몫을 잰다', () => {
    const cloth = new ClothShape();
    const moved = layOutCloth(CLOTH_OPTIONS).map((v, p) => (p % 4 === 0 ? v + 0.25 : v));
    expect(cloth.receive(moved)).toBeCloseTo(0.25, 5);
    expect(cloth.drift()[0]).toBeCloseTo(0.25, 4);
    expect(cloth.drift()[1]).toBeCloseTo(0, 4);
  });

  it('그리는 면의 삼각형은 모두 위를 본다', () => {
    const index = gridIndex(5);
    expect(index.length).toBe(4 * 4 * 6);
    const at = (v: number) => [v % 5, Math.floor(v / 5)];
    for (let t = 0; t < index.length; t += 3) {
      const [[ax, az], [bx, bz], [cx, cz]] = [at(index[t]), at(index[t + 1]), at(index[t + 2])];
      expect((bz - az) * (cx - ax) - (bx - ax) * (cz - az)).toBeGreaterThan(0);
    }
  });
});

describe('손', () => {
  it('손이 옮긴 만큼 끌고, 빨리 휘둘러도 끝을 넘지 않는다', () => {
    const cloth = new ClothShape();
    const hand = new Hand();
    expect(hand.step(cloth, DT, { mode: 'crumple', x: 0, z: 0 }).move).toEqual([0, 0]);
    expect(hand.step(cloth, DT, { mode: 'crumple', x: 0.01, z: 0 }).move[0]).toBeCloseTo(0.01);
    expect(Math.hypot(...hand.step(cloth, DT, { mode: 'crumple', x: 3, z: 4 }).move)).toBeCloseTo(0.03);
    expect(hand.step(cloth, DT, null)).toMatchObject({ mode: null, move: [0, 0], flatten: false });
  });

  it('모두 펴기는 정한 시간 동안만 이어진다', () => {
    const cloth = new ClothShape();
    const hand = new Hand();
    hand.flattenAll();
    let steps = 0;
    while (hand.step(cloth, DT, null).flatten) steps++;
    expect(steps).toBeGreaterThanOrEqual(Math.round(HAND.flattenSeconds / DT));
    expect(steps).toBeLessThanOrEqual(Math.round(HAND.flattenSeconds / DT) + 1);
    expect(hand.flattening).toBe(false);
  });
});

describe('튜닝과 재질', () => {
  it('값 파일이 페이지와 맞는다', () => {
    expect(HOLO_TUNING.problems).toEqual([]);
  });

  it('천·바닥 재질 타입이 읽는 값이 튜닝에 있다', async () => {
    const { HOLO_TYPES } = await import('./graphics/gpu/holoTypes');
    expect(HOLO_TYPES.map((t) => t.name)).toEqual(['holo.cloth', 'holo.floor']);
    for (const type of HOLO_TYPES) {
      const names = type.params.map((p) => p.name);
      expect(new Set(names).size).toBe(names.length);
      for (const name of names) expect(type.shader).toContain(`material.${name}`);
    }
  });

  it('조립한 셰이더가 GPU 없는 WGSL 검사를 통과한다 (색·깊이 보기)', async () => {
    const { HOLO_TYPES } = await import('./graphics/gpu/holoTypes');
    const { assembleShader, MaterialRegistry, ShaderLibrary } = await import('../../lib/render');
    const { SHARED_CHUNKS } = await import('../../lib/shading/wgsl/install');
    const { lintWgsl } = await import('../../lib/render/testing/wgslLint');
    const library = new ShaderLibrary();
    for (const chunk of SHARED_CHUNKS) library.register(chunk, true);
    const registry = new MaterialRegistry();
    const stream = { stride: 12, attributes: [{ semantic: 'position', format: 'float32x3', offset: 0 }] } as const;
    for (const type of HOLO_TYPES) {
      const entry = registry.register(type);
      for (const flavor of ['color', 'depth'] as const) {
        const code = assembleShader({ entry, streams: [stream], defines: [], library, flavor });
        expect(lintWgsl(code), `${type.name} ${flavor}`).toEqual([]);
      }
    }
  });
});
