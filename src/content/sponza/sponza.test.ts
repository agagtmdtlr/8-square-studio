import { describe, expect, it } from 'vitest';
import { PBR_OCCLUSION_VIEWS } from '../../lib/shading';
import type { Vec3 } from '../../lib/math/math';
import { inView, sponzaClothKind } from './graphics/sponzaCloth';
import { clothEnabled, skyDirections } from './look';
import { Shelter } from './objects/shelter';
import { Daytime, FIRST_HOUR, hourText, LAST_HOUR, startHour, sunAt } from './objects/daytime';
import { DEFAULT_RAIN, startRain, Weather } from './objects/weather';
import { rainMix } from './sound/rainSound';
import { SPONZA_TUNING } from './tuning';
import { hdrActive, postEnabled, sponzaEnvironment } from '.';
import { writeGlb } from '../../lib/gltf';
import { RenderContext } from '../../lib/render';
import { fakeGpu, flush } from '../../lib/render/testing/fakeGpu';
import { Mesh } from '../../lib/scene';
import { SponzaGpuScene } from './graphics/gpu/sponzaGpuScene';

describe('Sponza', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(SPONZA_TUNING.problems).toEqual([]);
  });

  it('처음 후처리는 블룸 → HDR 카메라이고 그때 재질은 톤 매핑하지 않는다', () => {
    const { chain } = SPONZA_TUNING.values.post;
    expect(chain).toEqual(['bloom', 'hdrCamera']);
    expect(hdrActive(chain, SPONZA_TUNING.values.hdrCamera.enabled)).toBe(true);
    expect(hdrActive(['bloom'], true)).toBe(false);
    expect(hdrActive(chain, false)).toBe(false);
    expect(hdrActive(chain, true, false)).toBe(false);
  });

  it('`?post=off`면 후처리 없이 예전처럼 그린다', () => {
    expect(postEnabled('?post=off')).toBe(false);
    expect(postEnabled('?profile')).toBe(true);
  });

  it('하늘 가림 방향은 셰이더가 받는 수만큼이고 모두 하늘 쪽 단위 벡터다', () => {
    const directions = skyDirections();
    expect(directions).toHaveLength(PBR_OCCLUSION_VIEWS);
    for (const d of directions) {
      expect(Math.hypot(...d)).toBeCloseTo(1, 6);
      expect(d[1]).toBeGreaterThan(0.3);
    }
  });
});

describe('Sponza 천', () => {
  it('glTF 재질 번호로 1층 커튼과 2층 장식천을 고른다', () => {
    expect(sponzaClothKind(17)).toBe('hanging');
    expect(sponzaClothKind(14)).toBe('draped');
    expect(sponzaClothKind(3)).toBeNull();
    expect(sponzaClothKind(undefined)).toBeNull();
  });

  it('`?cloth=off`면 천이 움직이지 않는다', () => {
    expect(clothEnabled('?cloth=off')).toBe(false);
    expect(clothEnabled('?profile')).toBe(true);
  });

  it('카메라 앞에 있고 가까운 천만 본다', () => {
    const camera = { position: [0, 0, 0] as Vec3, target: [1, 0, 0] as Vec3, up: [0, 1, 0] as Vec3, fovY: 1, near: 0.05, far: 100 };
    expect(inView(camera, [5, 0, 0], 1)).toBe(true);
    expect(inView(camera, [-5, 0, 0], 1)).toBe(false);
    expect(inView(camera, [-0.5, 0, 0], 1)).toBe(true);
    expect(inView(camera, [30, 0, 0], 1, 18)).toBe(false);
  });
});

describe('Sponza 날씨', () => {
  const run = (weather: Weather, seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) weather.advance(1 / 60);
  };

  it('맑게 시작하고, 비를 켜면 바닥이 젖었다가 그친 뒤 천천히 마른다', () => {
    const weather = new Weather();
    run(weather, 5);
    expect([weather.rain, weather.wet, weather.overcast]).toEqual([0, 0, 0]);
    weather.toggle();
    expect(weather.target).toBe(DEFAULT_RAIN);
    run(weather, 30);
    expect(weather.rain).toBe(DEFAULT_RAIN);
    expect(weather.wet).toBeGreaterThan(0.9);
    expect(weather.overcast).toBe(1);
    weather.toggle();
    run(weather, 10);
    expect(weather.rain).toBe(0);
    expect(weather.wet).toBeGreaterThan(0.5);
    run(weather, SPONZA_TUNING.values.rain.drySeconds);
    expect(weather.wet).toBe(0);
  });

  it('세기는 0~1에서 멈추고, 다시 켜면 마지막 세기로 돌아온다', () => {
    const weather = new Weather();
    let changes = 0;
    const stop = weather.onChange(() => changes++);
    weather.target = 7;
    expect(weather.target).toBe(1);
    weather.target = 0.3;
    weather.target = -2;
    expect(weather.target).toBe(0);
    weather.toggle();
    expect(weather.target).toBe(0.3);
    expect(changes).toBe(4);
    stop();
  });

  it('해는 +X에서 떠 한낮에 가장 높고 −X로 진다. 처음 시각은 예전 해 방향이다', () => {
    expect(sunAt(7)[0]).toBeGreaterThan(0.9);
    expect(sunAt(17)[0]).toBeLessThan(-0.9);
    expect(sunAt(12)[1]).toBeGreaterThan(sunAt(9)[1]);
    const before = [0.15, 1, 0.2].map((v) => v / Math.hypot(0.15, 1, 0.2));
    sunAt(SPONZA_TUNING.values.environment.startHour).forEach((v, i) => expect(v).toBeCloseTo(before[i], 2));
  });

  it('고른 시각을 부드럽게 따라가고 해가 떠 있는 동안으로 자른다', () => {
    const day = new Daytime(12);
    day.target = 40;
    expect(day.target).toBe(LAST_HOUR);
    day.advance(0.1);
    expect(day.hour).toBeGreaterThan(12);
    expect(day.hour).toBeLessThan(LAST_HOUR);
    for (let i = 0; i < 300; i++) day.advance(1 / 60);
    expect(day.hour).toBe(LAST_HOUR);
    expect(startHour('?hour=2')).toBe(FIRST_HOUR);
    expect(startHour('')).toBe(SPONZA_TUNING.values.environment.startHour);
    expect([hourText(9.25), hourText(12), hourText(17.5)]).toEqual(['오전 9:15', '오후 12:00', '오후 5:30']);
  });

  it('`?rain=`은 비가 이미 내린 채로 연다', () => {
    expect(startRain('')).toBe(0);
    expect(startRain('?rain=0.6')).toBe(0.6);
    expect(startRain('?rain=abc')).toBe(0);
    expect(new Weather(1).wet).toBe(1);
  });

  it('지붕 높이 격자는 지붕 아래만 막히고, 처마 가까이에서는 그 사이다', () => {
    // x < 0에만 높이 5의 지붕이 있는 20×20m
    const shelter = new Shelter([-15, -10], [10, 10]);
    shelter.addTriangle([-15, 5, -10], [0, 5, -10], [0, 5, 10]);
    shelter.addTriangle([-15, 5, -10], [0, 5, 10], [-15, 5, 10]);
    expect(shelter.isOpen(-5, 1.7, 0)).toBe(false);
    expect(shelter.isOpen(-5, 6, 0)).toBe(true);
    expect(shelter.isOpen(5, 1.7, 0)).toBe(true);
    expect(shelter.openness([-7, 1.7, 0])).toBe(0);
    expect(shelter.openness([6, 1.7, 0])).toBe(1);
    const edge = shelter.openness([-0.3, 1.7, 0]);
    expect(edge).toBeGreaterThan(0.1);
    expect(edge).toBeLessThan(0.7);
  });

  it('빗소리는 셀수록 크고, 지붕 아래에서는 먹먹하고 작다. 맑고 마르면 조용하다', () => {
    const light = rainMix({ rain: 0.2, wet: 1, openness: 1 });
    const heavy = rainMix({ rain: 1, wet: 1, openness: 1 });
    const under = rainMix({ rain: 1, wet: 1, openness: 0 });
    expect(heavy.wash).toBeGreaterThan(light.wash * 2);
    expect(under.wash).toBeLessThan(heavy.wash);
    expect(under.cutoff).toBeLessThan(heavy.cutoff / 4);
    expect(under.roof).toBeGreaterThan(0);
    expect(heavy.roof).toBe(0);
    const { wash, patter, body, roof, drips } = rainMix({ rain: 0, wet: 0, openness: 0.5 });
    expect([wash, patter, body, roof, drips]).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('Sponza gpu 길', () => {
  /** 삼각형 하나짜리 GLB (재질: 알파로 자르는 양면) */
  function triangleGlb(): ArrayBuffer {
    const positions = new Float32Array([0, 0, 0, 2, 0, 0, 0, 4, 0]);
    return writeGlb(
      {
        asset: { version: '2.0' },
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0, scale: [2, 2, 2] }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
        accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
        bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
        buffers: [{ byteLength: 36 }],
        materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.5, 0.4, 0.3, 1], metallicFactor: 0 }, alphaMode: 'MASK', doubleSided: true }],
      },
      new Uint8Array(positions.buffer),
    );
  }

  /** 1층 커튼 재질(17)을 입힌 2×3m 평평한 천 하나짜리 GLB (z = -3) */
  function curtainGlb(): ArrayBuffer {
    const columns = 10;
    const rows = 15;
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= columns; i++) {
        positions.push((i / columns) * 2, (j / rows) * 3, -3);
        normals.push(0, 0, 1);
        if (i === columns || j === rows) continue;
        const a = j * (columns + 1) + i;
        indices.push(a, a + 1, a + columns + 1, a + 1, a + columns + 2, a + columns + 1);
      }
    }
    const vertices = new Float32Array([...positions, ...normals]);
    const index = new Uint32Array(indices);
    const bytes = new Uint8Array(vertices.byteLength + index.byteLength);
    bytes.set(new Uint8Array(vertices.buffer), 0);
    bytes.set(new Uint8Array(index.buffer), vertices.byteLength);
    const half = vertices.byteLength / 2;
    const count = positions.length / 3;
    return writeGlb(
      {
        asset: { version: '2.0' },
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 17 }] }],
        accessors: [
          { bufferView: 0, componentType: 5126, count, type: 'VEC3' },
          { bufferView: 1, componentType: 5126, count, type: 'VEC3' },
          { bufferView: 2, componentType: 5125, count: index.length, type: 'SCALAR' },
        ],
        bufferViews: [
          { buffer: 0, byteOffset: 0, byteLength: half },
          { buffer: 0, byteOffset: half, byteLength: half },
          { buffer: 0, byteOffset: vertices.byteLength, byteLength: index.byteLength },
        ],
        buffers: [{ byteLength: bytes.byteLength }],
        materials: Array.from({ length: 18 }, () => ({ doubleSided: true })),
      },
      bytes,
    );
  }

  it('glTF 재질을 공용 PBR로 바꾸고, 모델 둘레로 그림자·하늘 가림을 잡는다', async () => {
    const fake = fakeGpu();
    const errors: unknown[] = [];
    const render = new RenderContext(fake.gpu, { onError: (e) => errors.push(e) });
    const scene = new SponzaGpuScene(render, { source: async () => triangleGlb(), decode: null, cloth: false, onError: (e) => errors.push(e) });
    await scene.ready;
    expect(errors).toEqual([]);
    expect(scene.stats).toMatchObject({ meshes: 1, triangles: 1 });
    const view = { camera: { position: [0, 1, 5] as Vec3, target: [0, 1, 0] as Vec3, up: [0, 1, 0] as Vec3, fovY: 1, near: 0.05, far: 120 }, environment: sponzaEnvironment() };
    scene.sync(view, false);
    // 월드 상자 (0,0,0)~(4,8,0): 가운데 (2,4,0), 반 대각선
    const shadow = render.lights!.sun.shadow!;
    expect(shadow.center).toEqual([2, 4, 0]);
    expect(shadow.radius).toBeCloseTo(Math.hypot(4, 8) / 2);
    expect(shadow.distance).toBeCloseTo(shadow.radius * 2);
    let part: Mesh | null = null;
    scene.scene.traverse((n) => {
      if (n instanceof Mesh && n.name !== 'sponza sky') part = n;
    });
    const material = (part as Mesh | null)!.material;
    expect(material.get('baseColor')).toEqual([0.5, 0.4, 0.3]);
    expect(material.get('alphaTest')).toBe(0.5);
    expect(material.defines()).toEqual([
      ['ALPHA_TEST', true],
      ['DOUBLE_SIDED', true],
    ]);
    render.render(view);
    await flush();
    expect(render.render(view).draws).toBeGreaterThan(0);
    scene.dispose();
  });

  it('비가 오면 1층 바닥을 물막으로 바꾸고 거울상을 그린다. 맑으면 그리지 않는다', async () => {
    const errors: unknown[] = [];
    const render = new RenderContext(fakeGpu().gpu, { onError: (e) => errors.push(e) });
    // 20×20m 바닥(y = 0), 그 위 지붕(y = 5, 반쪽), 바닥 밑 판(y = -1)
    const quad = (x0: number, x1: number, y: number) => [x0, y, -10, x1, y, 10, x1, y, -10, x0, y, -10, x0, y, 10, x1, y, 10];
    const pieces = [quad(-10, 10, 0), [...quad(-10, 0, 5), ...quad(-10, 10, -1)]];
    const data = new Float32Array(pieces.flat());
    let offset = 0;
    const views = pieces.map((p) => {
      const view = { buffer: 0, byteOffset: offset, byteLength: p.length * 4 };
      offset += view.byteLength;
      return view;
    });
    const glb = writeGlb(
      {
        asset: { version: '2.0' },
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: pieces.map((_, i) => ({ attributes: { POSITION: i }, material: 0 })) }],
        accessors: pieces.map((p, i) => ({ bufferView: i, componentType: 5126, count: p.length / 3, type: 'VEC3' })),
        bufferViews: views,
        buffers: [{ byteLength: data.byteLength }],
        materials: [{}],
      },
      new Uint8Array(data.buffer),
    );
    const scene = new SponzaGpuScene(render, { source: async () => glb, decode: null, cloth: false, onError: (e) => errors.push(e) });
    await scene.ready;
    const view = { camera: { position: [5, 1.7, 0] as Vec3, target: [0, 1, 0] as Vec3, up: [0, 1, 0] as Vec3, fovY: 1, near: 0.05, far: 120 }, environment: sponzaEnvironment() };
    const shown = () => {
      const names: string[] = [];
      scene.scene.traverse((n) => {
        if (!(n instanceof Mesh)) return;
        for (let at: typeof n.parent | typeof n = n; at; at = at.parent) if (!at.visible) return;
        names.push(n.name);
      });
      return names;
    };
    const draw = async (weather?: Weather) => {
      // 간접광 프로브가 처음 자리 잡을 때까지(여덟 프레임 남짓) 물막은 기다린다
      for (let i = 0; i < 16; i++) {
        scene.sync(view, true, weather);
        render.render(view);
        await flush();
      }
    };
    await draw();
    expect(shown()).toContain('sponza under floor');
    for (const name of ['sponza mirror', 'sponza wet floor', 'sponza rain streaks']) expect(shown()).not.toContain(name);
    const dry = shown().length;
    await draw(new Weather(0.8));
    expect(errors).toEqual([]);
    expect(shown()).toEqual(expect.arrayContaining(['sponza mirror', 'sponza wet floor', 'sponza rain streaks', 'sponza rain splashes']));
    expect(shown()).not.toContain('sponza under floor');
    // 마른 바닥과 바닥 밑 판이 빠지고 물막·거울상·빗줄기·튀는 물이 들어온다
    expect(shown().length).toBe(dry + 2);
    expect(scene.shelter!.isOpen(-5, 1.7, 0)).toBe(false);
    expect(scene.shelter!.isOpen(5, 1.7, 0)).toBe(true);
    await draw();
    expect(shown().length).toBe(dry);
    scene.dispose();
  });

  it('프레임 시간을 넘기면 천이 바람에 계속 움직인다', async () => {
    const errors: unknown[] = [];
    const render = new RenderContext(fakeGpu().gpu, { onError: (e) => errors.push(e) });
    const scene = new SponzaGpuScene(render, { source: async () => curtainGlb(), decode: null, cloth: true, onError: (e) => errors.push(e) });
    await scene.ready;
    expect(errors).toEqual([]);
    expect(scene.cloth!.stats.pieces).toBe(1);
    let updated = 0;
    for (let frame = 0; frame < 120; frame++) {
      scene.advance(1 / 60);
      updated += scene.cloth!.stats.updated;
    }
    expect(scene.seconds).toBeCloseTo(2);
    // 한 걸음이 1/30초라 2초면 약 60걸음이다
    expect(updated).toBeGreaterThan(50);
    let moved = 0;
    scene.scene.traverse((n) => {
      if (!(n instanceof Mesh) || n.name === 'sponza sky') return;
      const position = n.geometry.getAttribute('position')!;
      // 빗줄기 사각형은 화면 모서리(두 칸)라 뺀다
      if (position.itemSize !== 3) return;
      for (let k = 0; k < position.count; k++) moved = Math.max(moved, Math.abs(position.get(k, 2) + 3));
    });
    expect(moved).toBeGreaterThan(0.02);
    scene.dispose();
  });
});
