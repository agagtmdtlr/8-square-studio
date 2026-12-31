import type { Geometry } from '../../../../lib/geometry';
import { boxGeometry, capsuleGeometry, cylinderGeometry, planeGeometry, sphereGeometry } from '../../../../lib/geometry';
import { BufferUsage, type GpuBuffer, type GpuContext } from '../../../../lib/gpu';
import type { RenderContext, RenderFeature } from '../../../../lib/render';
import { BufferRef, Material, Mesh, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { FOREST_RIGHT, type ForestData } from '../../objects/plants';
import { TUNED } from '../../tuning';
import {
  BRANCH_MATERIAL,
  BRANCHES,
  CORE_MATERIAL,
  FOREST_MATERIALS,
  FROND_MATERIAL,
  FRONDS,
  LEAF_MATERIAL,
  SKY_MATERIAL,
  SOLID_MATERIAL,
  TRUNK_MATERIAL,
  VINE_MATERIAL,
  WATER_MATERIAL,
} from './forestMaterial';

/** 사람이 앉은 자리 (풀밭 띠 왼쪽 끝). 앉은키 1.2m */
export const PERSON_AT = [-36.6, 0.33, -44.6] as const;

/** 배치 배열을 저장 버퍼로 올리는 기능. 배치가 오면 한 번 올리고 그대로 둔다 */
class ForestBuffers implements RenderFeature {
  readonly name = 'rainforest-buffers';
  readonly refs = { plants: new BufferRef('rainforest plants'), cards: new BufferRef('rainforest cards'), vines: new BufferRef('rainforest vines') };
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
    for (const key of ['plants', 'cards', 'vines'] as const) {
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
  private readonly person: Material[] = [];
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
      layer?: number;
      buffer?: keyof ForestBuffers['refs'];
      place?: (mesh: Mesh) => void;
    }
    /** 같은 모양을 물 위와 물 밑에 한 벌씩 올린다 */
    const both = (name: string, geometry: Geometry, type: { name: string }, { count, first, mirrorStride = 1, layer = 0, buffer, place }: Draw = {}): Material[] =>
      [0, 1].map((mirror) => {
        const label = `${name}${mirror ? ' mirror' : ''}`;
        const stride = mirror ? mirrorStride : 1;
        const material = new Material(type.name, {}, label).set('mirror', mirror).set('layer', layer).set('stride', stride);
        if (buffer) material.setBuffer(buffer, buffers.refs[buffer]);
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
    both('cores', sphereGeometry({ widthSegments: 18, heightSegments: 10 }), CORE_MATERIAL, { count: (d) => d.plantCount - d.palmCount, first: (d) => d.palmCount, buffer: 'plants' });
    both('giant trunks', cylinderGeometry({ radialSegments: 20, heightSegments: 40, openEnded: true }), TRUNK_MATERIAL, { count: (d) => d.palmCount + d.giantCount, buffer: 'plants' });
    both('trunks', cylinderGeometry({ radialSegments: 7, heightSegments: 10, openEnded: true }), TRUNK_MATERIAL, { count: (d) => d.plantCount - d.palmCount - d.giantCount, first: (d) => d.palmCount + d.giantCount, buffer: 'plants' });
    both('branches', cylinderGeometry({ radialSegments: 6, heightSegments: 10, openEnded: true }), BRANCH_MATERIAL, { count: (d) => d.giantCount * BRANCHES, first: (d) => d.palmCount, buffer: 'plants' });
    both('fronds', planeGeometry({ widthSegments: 4, heightSegments: 12 }), FROND_MATERIAL, { count: (d) => d.palmCount * FRONDS, buffer: 'plants' });
    both('leaves', planeGeometry(), LEAF_MATERIAL, { count: (d) => d.cardCount, mirrorStride: 2, buffer: 'cards' });
    both('vines', planeGeometry({ widthSegments: 1, heightSegments: 10 }), VINE_MATERIAL, { count: (d) => d.vineCount, buffer: 'vines' });

    // 풀밭 띠: 왼쪽 끝은 물로 가늘게 뻗는다
    both('shore', boxGeometry({ width: FOREST_RIGHT + 48, height: 0.3, depth: 3.4 }), SOLID_MATERIAL, { place: (m) => m.setPosition((FOREST_RIGHT - 16) / 2, 0.15, -45.2) });
    both('spit', cylinderGeometry({ radiusTop: 1, radiusBottom: 1.1, height: 0.3, radialSegments: 24 }), SOLID_MATERIAL, { place: (m) => m.setPosition(-33, 0.14, -44.6).setScale(7.5, 1, 1) });

    // 숲을 바라보며 앉은 사람 (등을 세우고 다리를 접었다)
    const [px, py, pz] = PERSON_AT;
    const part = (name: string, g: Geometry, x: number, y: number, z: number, tilt = 0, scale: readonly [number, number, number] = [1, 1, 1]) => {
      this.person.push(...both(name, g, SOLID_MATERIAL, { layer: 1, place: (m) => m.setPosition(px + x, py + y, pz + z).setRotation(0, 0, tilt).setScale(...scale) }));
    };
    part('person torso', capsuleGeometry({ radius: 0.17, height: 0.36 }), 0, 0.42, 0, -0.08, [1, 1, 1.25]);
    part('person head', sphereGeometry({ radius: 0.125, widthSegments: 16, heightSegments: 12 }), 0.07, 1.0, 0, 0, [1, 1.15, 0.95]);
    part('person neck', capsuleGeometry({ radius: 0.06, height: 0.12 }), 0.04, 0.82, 0);
    for (const side of [-1, 1]) {
      part(`person thigh ${side}`, capsuleGeometry({ radius: 0.095, height: 0.36 }), 0.24, 0.2, side * 0.14, -1.2);
      part(`person shin ${side}`, capsuleGeometry({ radius: 0.065, height: 0.34 }), 0.32, 0.09, side * 0.06, 1.45);
      part(`person arm ${side}`, capsuleGeometry({ radius: 0.05, height: 0.4 }), 0.12, 0.46, side * 0.23, 0.6);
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
    const { forest, water } = TUNED;
    for (const m of this.materials) {
      m.set('clock', this.clock)
        .set('tall', forest.tall)
        .set('wind', forest.wind)
        .set('haze', forest.haze)
        .set('vines', forest.vines)
        .set('leaf', forest.leaf)
        .set('reflection', water.reflection)
        .set('ripple', water.ripple);
    }
    for (const m of this.person) m.set('solid', forest.person);
  }
}
