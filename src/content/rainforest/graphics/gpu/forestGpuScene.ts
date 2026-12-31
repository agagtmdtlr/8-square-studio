import type { Geometry } from '../../../../lib/geometry';
import { boxGeometry, cylinderGeometry, planeGeometry, sphereGeometry } from '../../../../lib/geometry';
import type { RenderContext } from '../../../../lib/render';
import { Material, Mesh, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { TUNED } from '../../tuning';
import {
  FOREST_MATERIALS,
  FROND_MATERIAL,
  LEAF_MATERIAL,
  SKY_MATERIAL,
  SOLID_MATERIAL,
  TRUNK_MATERIAL,
  VINE_MATERIAL,
  WATER_MATERIAL,
} from './forestMaterial';

/** 나무 목록 크기와 겹별 잎 카드 수 (셰이더의 `N_TREES`·`FRONDS`·`CROWN_CARDS`와 같다) */
export const TREES = 64;
export const FRONDS = 13;
export const CROWN_CARDS = 260;
export const MASS_CARDS = 14000;
export const BUSH_CARDS = 2500;
export const VINE_STRIPS = 1400;
/** 사람이 앉은 자리 (풀밭 띠 왼쪽 끝) */
export const PERSON_AT = [-36.5, 0.35, -45] as const;

/**
 * 우림 장면. 줄기·야자 잎·잎 카드·덩굴은 인스턴스 수만 정하고 자리는 셰이더가 해시로 짓는다 (`forestMaterial.ts`).
 * 모든 그리기는 한 번 더 y를 뒤집어(`mirror`) 물 밑에 그리고, 반투명한 물 판이 그 위를 덮는다. 사람은 키 2m라 숲(36m)에 비해 아주 작다.
 */
export class ForestGpuScene {
  readonly scene = new Scene('rainforest');
  private readonly materials: Material[] = [];
  private readonly person: Material[] = [];
  private clock = 0;

  constructor(render: RenderContext) {
    installShading(render);
    for (const type of FOREST_MATERIALS) render.materials.register(type);

    /** 같은 모양을 물 위와 물 밑에 한 벌씩 올린다 */
    const both = (geometry: Geometry, type: { name: string }, name: string, count: number, layer = 0, place?: (m: Mesh) => void): Material[] => {
      const made: Material[] = [];
      for (const mirror of [0, 1]) {
        const material = new Material(type.name, {}, `${name}${mirror ? ' mirror' : ''}`).set('mirror', mirror).set('layer', layer);
        const mesh = new Mesh(geometry, material, `${name}${mirror ? ' mirror' : ''}`);
        // 물 밑 비침은 흐리고 어두워서 카드를 반만 그리고 크게 그린다
        mesh.instanceCount = mirror && count > 1000 ? Math.floor(count * 0.5) : count;
        mesh.frustumCulled = false;
        place?.(mesh);
        this.scene.add(mesh);
        this.materials.push(material);
        made.push(material);
      }
      return made;
    };

    both(planeGeometry({ width: 1400, height: 400 }), SKY_MATERIAL, 'sky', 1, 0, (m) => m.setPosition(100, 200, -250));
    both(cylinderGeometry({ radialSegments: 14, heightSegments: 48, openEnded: true }), TRUNK_MATERIAL, 'trunks', TREES);
    both(planeGeometry({ widthSegments: 4, heightSegments: 14 }), FROND_MATERIAL, 'fronds', TREES * FRONDS);
    both(planeGeometry(), LEAF_MATERIAL, 'crowns', TREES * CROWN_CARDS, 0);
    both(planeGeometry(), LEAF_MATERIAL, 'mass', MASS_CARDS, 1);
    both(planeGeometry(), LEAF_MATERIAL, 'bushes', BUSH_CARDS, 2);
    both(planeGeometry({ widthSegments: 1, heightSegments: 14 }), VINE_MATERIAL, 'vines', VINE_STRIPS);

    // 풀밭 띠
    both(boxGeometry({ width: 144, height: 0.35, depth: 3 }), SOLID_MATERIAL, 'shore', 1, 0, (m) => m.setPosition(33, 0.175, -45));
    // 숲 안쪽 어둠 (잎 카드 틈 뒤): 숲 키의 70%까지
    both(planeGeometry({ width: 140, height: 28 }), SOLID_MATERIAL, 'inner wall', 1, 2, (m) => m.setPosition(37, 14, -61));
    // 앉은 사람
    const [px, py, pz] = PERSON_AT;
    const part = (g: Geometry, x: number, y: number, z: number, name: string) => {
      this.person.push(...both(g, SOLID_MATERIAL, name, 1, 1, (m) => m.setPosition(px + x, py + y, pz + z)));
    };
    part(boxGeometry({ width: 0.6, height: 0.84, depth: 0.4 }), 0, 0.45, 0, 'person torso');
    part(boxGeometry({ width: 0.56, height: 0.22, depth: 0.7 }), 0, 0.11, 0.14, 'person legs');
    part(sphereGeometry({ radius: 0.17, widthSegments: 12, heightSegments: 8 }), 0, 1.07, 0, 'person head');

    // 물 판: 위가 비치는 반투명 판 (가장 나중에 그린다)
    const water = new Mesh(planeGeometry({ width: 1400, height: 340 }).rotateX(-Math.PI / 2), new Material(WATER_MATERIAL.name, {}, 'water'), 'water');
    water.setPosition(100, 0, -140);
    water.frustumCulled = false;
    this.scene.add(water);
    this.materials.push(water.material);
    render.addScene(this.scene);
  }

  advance(seconds: number): void {
    this.clock += seconds;
  }

  /** 튜닝 값을 재질에 쓴다 */
  sync(): void {
    const { forest, water } = TUNED;
    for (const m of this.materials) {
      m.set('clock', this.clock)
        .set('height', 36 * forest.tall)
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
