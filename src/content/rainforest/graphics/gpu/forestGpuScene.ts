import type { Geometry } from '../../../../lib/geometry';
import { capsuleGeometry, cylinderGeometry, planeGeometry, sphereGeometry } from '../../../../lib/geometry';
import { BufferUsage, type GpuBuffer, type GpuContext } from '../../../../lib/gpu';
import type { RenderContext, RenderFeature } from '../../../../lib/render';
import { BufferRef, Material, Mesh, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import type { ForestData } from '../../objects/plants';
import { TUNED } from '../../tuning';
import {
  BRANCH_MATERIAL,
  CANOPY_MATERIAL,
  CORE_MATERIAL,
  FOREST_MATERIALS,
  FROND_MATERIAL,
  FRONDS,
  GRASS_MATERIAL,
  GROUND_MATERIAL,
  LEAF_MATERIAL,
  MIST_MATERIAL,
  PERSON_AT,
  RAIN_MATERIAL,
  ROCK_MATERIAL,
  SKY_MATERIAL,
  SOLID_MATERIAL,
  TRUNK_MATERIAL,
  VINE_MATERIAL,
  WATER_MATERIAL,
} from './forestMaterial';

export { PERSON_AT };

/** 사람의 색: 머리와 바지, 겉옷, 살갗, 배낭과 신발 */
type Tone = 'dark' | 'jacket' | 'skin' | 'pack';

/** 풀잎과 물가 돌의 수 */
const GRASS_BLADES = 42000;
const ROCKS = 110;
/** 빗줄기와 튀는 물방울의 수 (비의 양이 1.5일 때 모두 보인다) */
const RAIN_STREAKS = 9000;
const RAIN_SPLASHES = 2600;
/** 물안개 판: 자리(z), 높이. 앞의 셋은 물 위, 뒤의 셋은 숲 앞과 나무 층 사이에 선다 */
const MIST_SHEETS: readonly (readonly [number, number])[] = [[-128, 13], [-14, 2.6], [-25, 4], [-36, 6], [-43.2, 9], [-50.4, 17], [-56, 27]];

/** 배치 배열을 저장 버퍼로 올리는 기능. 배치가 오면 한 번 올리고 그대로 둔다 */
class ForestBuffers implements RenderFeature {
  readonly name = 'rainforest-buffers';
  readonly refs = { plants: new BufferRef('rainforest plants'), cards: new BufferRef('rainforest cards'), vines: new BufferRef('rainforest vines'), lobes: new BufferRef('rainforest lobes') };
  private made: GpuBuffer[] = [];
  private gpu: GpuContext | null = null;
  private data: ForestData | null = null;

  constructor(private readonly buffers: Map<BufferRef, GpuBuffer>) {}

  setData(data: ForestData): void {
    this.data = data;
    this.upload();
  }

  attach(gpu: GpuContext): void {
    this.gpu = gpu;
    this.upload();
  }

  private upload(): void {
    const { gpu, data } = this;
    if (!gpu || !data) return;
    this.release();
    for (const key of ['plants', 'cards', 'vines', 'lobes'] as const) {
      const buffer = gpu.buffer(BufferUsage.STORAGE, data[key].byteLength, `rainforest ${key}`);
      buffer.write(data[key]);
      this.buffers.set(this.refs[key], buffer);
      this.made.push(buffer);
    }
  }

  detach(): void {
    this.release();
    this.gpu = null;
  }

  private release(): void {
    for (const ref of Object.values(this.refs)) this.buffers.delete(ref);
    for (const buffer of this.made.splice(0)) buffer.destroy();
  }
}

/**
 * 우림 장면. 식물 배치(`objects/plants.ts`)를 버퍼에 올리고, 줄기·가지·야자 잎·머리 안쪽 덩이·잎 카드·덩굴을 인스턴스로 그린다.
 * 배치(`setData`)가 오기 전에는 빈 버퍼로 하나씩만 그려, 배치를 셈하는 동안 파이프라인을 미리 만든다.
 * 모든 그리기는 한 번 더 y를 뒤집어(`mirror`) 물 밑에 그리고, 반투명한 물 판이 그 위를 덮는다.
 */
export class ForestGpuScene {
  readonly scene = new Scene('rainforest');
  private readonly materials: Material[] = [];
  private readonly person: { material: Material; tone: Tone }[] = [];
  private readonly buffers: ForestBuffers;
  /** 배치가 오면 그릴 수와 시작 번호를 채우는 일 */
  private readonly fills: ((data: ForestData) => void)[] = [];
  private clock = 0;

  constructor(render: RenderContext) {
    installShading(render);
    for (const type of FOREST_MATERIALS) render.materials.register(type);
    const buffers = (this.buffers = new ForestBuffers(render.buffers));
    render.enable(buffers);

    interface Draw {
      /** 배치에서 그릴 수 (없으면 하나) */
      count?: (data: ForestData) => number;
      /** 식물 버퍼에서 시작하는 번호 */
      first?: (data: ForestData) => number;
      /** 물 밑에서는 이만큼 건너뛰며 그린다 */
      mirrorStride?: number;
      /** 물 위에서 건너뛰는 수 (먼 숲) */
      stride?: number;
      /** 물 건너 먼 자리에 그린다 */
      far?: boolean;
      layer?: number;
      buffers?: readonly (keyof ForestBuffers['refs'])[];
      place?: (mesh: Mesh) => void;
    }
    /** 같은 모양을 물 위와 물 밑에 한 벌씩 올린다 */
    const both = (name: string, geometry: Geometry, type: { name: string }, { count, first, stride: step = 1, mirrorStride = step, far = false, layer = 0, buffers: reads = [], place }: Draw = {}): Material[] =>
      [0, 1].map((mirror) => {
        const label = `${name}${mirror ? ' mirror' : ''}`;
        const stride = mirror ? mirrorStride : step;
        const material = new Material(type.name, {}, label).set('mirror', mirror).set('layer', layer).set('stride', stride).set('far', far ? 1 : 0);
        for (const key of reads) material.setBuffer(key, buffers.refs[key]);
        const mesh = new Mesh(geometry, material, label);
        if (count || first)
          this.fills.push((data) => {
            if (count) mesh.instanceCount = Math.floor(count(data) / stride);
            if (first) material.set('first', first(data));
          });
        mesh.frustumCulled = false;
        place?.(mesh);
        this.scene.add(mesh);
        this.materials.push(material);
        return material;
      });

    both('sky', sphereGeometry({ radius: 280, widthSegments: 64, heightSegments: 32 }), SKY_MATERIAL);
    both('cores', sphereGeometry({ widthSegments: 12, heightSegments: 7 }), CORE_MATERIAL, { count: (d) => d.lobeCount, buffers: ['lobes'] });
    both('giant trunks', cylinderGeometry({ radialSegments: 20, heightSegments: 40, openEnded: true }), TRUNK_MATERIAL, { count: (d) => d.palmCount + d.giantCount, buffers: ['plants'] });
    both('trunks', cylinderGeometry({ radialSegments: 7, heightSegments: 10, openEnded: true }), TRUNK_MATERIAL, { count: (d) => d.plantCount - d.palmCount - d.giantCount, first: (d) => d.palmCount + d.giantCount, buffers: ['plants'] });
    both('branches', cylinderGeometry({ radialSegments: 5, heightSegments: 7, openEnded: true }), BRANCH_MATERIAL, { count: (d) => d.lobeCount, buffers: ['plants', 'lobes'] });
    both('fronds', planeGeometry({ widthSegments: 4, heightSegments: 12 }), FROND_MATERIAL, { count: (d) => d.palmCount * FRONDS, buffers: ['plants'] });
    both('leaves', planeGeometry(), LEAF_MATERIAL, { count: (d) => d.cardCount, mirrorStride: 2, buffers: ['cards'] });
    both('vines', planeGeometry({ widthSegments: 1, heightSegments: 10 }), VINE_MATERIAL, { count: (d) => d.vineCount, buffers: ['vines'] });

    // 물 건너 뒤쪽의 우림 한 겹. 앞 숲의 배치를 먼 자리에 다시 그린다. 작게 보이니 잎은 네 장에 한 장만 크게, 통은 성기게 나눈다
    both('far cores', sphereGeometry({ widthSegments: 8, heightSegments: 5 }), CORE_MATERIAL, { far: true, count: (d) => d.lobeCount, buffers: ['lobes'] });
    both('far trunks', cylinderGeometry({ radialSegments: 5, heightSegments: 6, openEnded: true }), TRUNK_MATERIAL, { far: true, count: (d) => d.plantCount, buffers: ['plants'] });
    both('far fronds', planeGeometry({ widthSegments: 2, heightSegments: 5 }), FROND_MATERIAL, { far: true, count: (d) => d.palmCount * FRONDS, buffers: ['plants'] });
    both('far leaves', planeGeometry(), LEAF_MATERIAL, { far: true, stride: 4, mirrorStride: 6, count: (d) => d.cardCount, buffers: ['cards'] });
    both('far ground', planeGeometry({ widthSegments: 200, heightSegments: 6 }), GROUND_MATERIAL, { far: true });

    // 물가의 땅, 풀잎, 돌 (높이는 셰이더의 `groundAt` 하나를 함께 쓴다)
    both('ground', planeGeometry({ widthSegments: 620, heightSegments: 20 }), GROUND_MATERIAL);
    both('ground spit', planeGeometry({ widthSegments: 120, heightSegments: 48 }), GROUND_MATERIAL, { layer: 1 });
    both('grass', planeGeometry({ widthSegments: 1, heightSegments: 3 }), GRASS_MATERIAL, { count: () => GRASS_BLADES });
    both('rocks', sphereGeometry({ widthSegments: 14, heightSegments: 9 }), ROCK_MATERIAL, { count: () => ROCKS });

    // 숲 쪽을 바라보며 무릎을 세우고 앉은 사람. 오른손으로 잎자루를 쥔다
    const [px, py, pz] = PERSON_AT;
    const part = (name: string, g: Geometry, tone: Tone, x: number, y: number, z: number, tilt = 0, scale: readonly [number, number, number] = [1, 1, 1]) => {
      for (const material of both(name, g, SOLID_MATERIAL, { place: (m) => m.setPosition(px + x, py + y, pz + z).setRotation(0, 0, tilt).setScale(...scale) })) this.person.push({ material, tone });
    };
    /** 두 점을 잇는 팔다리 (옆에서 본 x, y) */
    const limb = (name: string, tone: Tone, radius: number, [ax, ay]: readonly [number, number], [bx, by]: readonly [number, number], z: number) =>
      part(name, capsuleGeometry({ radius, height: Math.hypot(bx - ax, by - ay) }), tone, (ax + bx) / 2, (ay + by) / 2, z, -Math.atan2(bx - ax, by - ay));
    const ball = (radius: number) => sphereGeometry({ radius, widthSegments: 18, heightSegments: 12 });
    part('person hips', ball(0.18), 'dark', 0, 0.13, 0, 0, [1.05, 0.8, 1.15]);
    part('person back', capsuleGeometry({ radius: 0.145, height: 0.3 }), 'jacket', 0.01, 0.4, 0, -0.1, [1, 1, 1.3]);
    part('person shoulders', ball(0.13), 'jacket', 0.03, 0.62, 0, 0, [0.95, 0.75, 1.75]);
    part('person collar', ball(0.085), 'jacket', 0.05, 0.73, 0, 0, [1, 0.6, 1.1]);
    part('person neck', capsuleGeometry({ radius: 0.05, height: 0.08 }), 'skin', 0.06, 0.77, 0);
    part('person face', ball(0.108), 'skin', 0.095, 0.92, 0, 0, [0.95, 1.15, 0.9]);
    part('person hair', ball(0.122), 'dark', 0.062, 0.95, 0, 0.25, [1, 1.1, 1]);
    part('person bun', ball(0.055), 'dark', -0.07, 0.97, 0);
    part('person pack', ball(0.16), 'pack', -0.19, 0.4, 0, -0.1, [0.72, 1.3, 1]);
    part('person bedroll', capsuleGeometry({ radius: 0.07, height: 0.2 }).rotateX(Math.PI / 2), 'dark', -0.19, 0.66, 0);
    limb('person far thigh', 'dark', 0.085, [0.02, 0.14], [0.35, 0.4], -0.12);
    limb('person far shin', 'dark', 0.06, [0.35, 0.4], [0.44, 0.08], -0.12);
    limb('person near thigh', 'dark', 0.088, [0.02, 0.13], [0.4, 0.29], 0.13);
    limb('person near shin', 'dark', 0.062, [0.4, 0.29], [0.62, 0.07], 0.13);
    part('person far boot', ball(0.075), 'pack', 0.5, 0.045, -0.12, 0, [1.55, 0.75, 0.9]);
    part('person near boot', ball(0.075), 'pack', 0.69, 0.045, 0.13, 0, [1.55, 0.75, 0.9]);
    limb('person far arm', 'jacket', 0.052, [0.04, 0.62], [0.2, 0.44], -0.21);
    limb('person far forearm', 'jacket', 0.045, [0.2, 0.44], [0.37, 0.45], -0.18);
    part('person far hand', ball(0.045), 'skin', 0.4, 0.46, -0.16);
    limb('person near arm', 'jacket', 0.054, [0.04, 0.61], [0.2, 0.47], 0.22);
    limb('person near forearm', 'jacket', 0.046, [0.2, 0.47], [0.2, 0.68], 0.22);
    part('person near hand', ball(0.046), 'skin', 0.2, 0.72, 0.21);

    // 비를 막으려고 받쳐 든 큰 잎과 잎자루
    both('canopy', planeGeometry({ widthSegments: 16, heightSegments: 16 }), CANOPY_MATERIAL);
    for (const m of both('canopy stalk', capsuleGeometry({ radius: 0.02, height: 0.92 }), SOLID_MATERIAL, { place: (m) => m.setPosition(px + 0.16, py + 1.04, pz + 0.16).setRotation(0, 0, 0.1) })) m.set('solid', [0.3, 0.42, 0.16]);

    // 물안개: 옆으로 흐르는 세로 판 일곱. 물 밑 비침을 먼저, 물 판 다음에 위쪽을 먼 것부터 그린다
    for (const [z, height] of MIST_SHEETS)
      both(`mist ${z}`, planeGeometry(), MIST_MATERIAL, {
        place: (m) => {
          m.setPosition(-20, height / 2, z).setScale(760, height, 1);
          m.renderOrder = m.name.endsWith('mirror') ? -1 : 1;
        },
      });
    // 비: 번호의 해시로 흩은 빗줄기와 물에 닿아 튀는 물방울 (물 밑에는 그리지 않는다)
    for (const [layer, count] of [RAIN_STREAKS, RAIN_SPLASHES].entries()) {
      const name = layer ? 'rain splashes' : 'rain streaks';
      const rain = new Mesh(planeGeometry(), new Material(RAIN_MATERIAL.name, {}, name).set('layer', layer), name);
      rain.instanceCount = count;
      rain.frustumCulled = false;
      rain.renderOrder = 2;
      this.scene.add(rain);
      this.materials.push(rain.material);
    }

    // 물 판: 위가 비치는 반투명 판 (가장 나중에 그린다)
    const water = new Mesh(planeGeometry({ width: 1400, height: 340 }).rotateX(-Math.PI / 2), new Material(WATER_MATERIAL.name, {}, 'water'), 'water');
    water.setPosition(100, 0, -120);
    water.frustumCulled = false;
    this.scene.add(water);
    this.materials.push(water.material);
    render.addScene(this.scene);
  }

  /** 배치를 올리고 그 수만큼 그리기 시작한다 */
  setData(data: ForestData): void {
    this.buffers.setData(data);
    for (const fill of this.fills) fill(data);
  }

  advance(seconds: number): void {
    this.clock += seconds;
  }

  /** 튜닝 값을 재질에 쓴다 */
  sync(): void {
    const { forest, water, weather } = TUNED;
    for (const m of this.materials) {
      m.set('clock', this.clock)
        .set('tall', forest.tall)
        .set('wind', forest.wind)
        .set('haze', forest.haze)
        .set('vines', forest.vines)
        .set('leaf', forest.leaf)
        .set('reflection', water.reflection)
        .set('ripple', water.ripple)
        .set('rain', weather.rain)
        .set('rings', weather.rings)
        .set('mist', weather.mist)
        .set('mistSpeed', weather.mistSpeed);
    }
    const tones = { dark: forest.person, jacket: forest.jacket, skin: [0.62, 0.42, 0.31], pack: [0.33, 0.24, 0.15] } as const;
    for (const { material, tone } of this.person) material.set('solid', tones[tone]);
  }
}
