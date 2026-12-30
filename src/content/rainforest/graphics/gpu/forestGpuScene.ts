import { boxGeometry, planeGeometry, sphereGeometry } from '../../../../lib/geometry';
import type { RenderContext } from '../../../../lib/render';
import { Material, Mesh, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { TUNED } from '../../tuning';
import { FOREST_MATERIAL } from './forestMaterial';

/** 그림 벽의 거리 (셰이더의 `RF_WALL_Z`와 같다) */
export const WALL_Z = 50;
/** 사람이 앉은 자리 (왼쪽 풀밭 끝, 벽보다 조금 앞) */
export const PERSON_AT = [-32.5, 0.25, -47] as const;

/**
 * 우림 장면: 그림 벽 한 장, 물 한 장, 앉은 사람(상자 몇 개와 구). 모두 재질 타입 `rainforest.paint` 하나를 `mode`만 달리해 그린다.
 * 사람은 일부러 아주 작다 (키 2m 안팎, 숲은 30m가 넘는다).
 */
export class ForestGpuScene {
  readonly scene = new Scene('rainforest');
  private readonly wall: Material;
  private readonly water: Material;
  private readonly person: Material;
  private clock = 0;

  constructor(render: RenderContext) {
    installShading(render);
    render.materials.register(FOREST_MATERIAL);
    this.wall = new Material(FOREST_MATERIAL.name, {}, 'forest wall').set('mode', 0);
    this.water = new Material(FOREST_MATERIAL.name, {}, 'forest water').set('mode', 1);
    this.person = new Material(FOREST_MATERIAL.name, {}, 'person').set('mode', 2);

    const wall = new Mesh(planeGeometry({ width: 800, height: 160 }), this.wall, 'wall').setPosition(120, 80, -WALL_Z);
    wall.frustumCulled = false;
    this.scene.add(wall);
    const water = new Mesh(planeGeometry({ width: 800, height: 200 }).rotateX(-Math.PI / 2), this.water, 'water').setPosition(120, 0, -20);
    water.frustumCulled = false;
    this.scene.add(water);

    const [px, py, pz] = PERSON_AT;
    const part = (g: ReturnType<typeof boxGeometry>, x: number, y: number, z: number, name: string) => {
      this.scene.add(new Mesh(g, this.person, name).setPosition(px + x, py + y, pz + z));
    };
    part(boxGeometry({ width: 0.6, height: 0.84, depth: 0.4 }), 0, 0.45, 0, 'person torso');
    part(boxGeometry({ width: 0.56, height: 0.22, depth: 0.7 }), 0, 0.11, 0.14, 'person legs');
    part(sphereGeometry({ radius: 0.17, widthSegments: 12, heightSegments: 8 }), 0, 1.07, 0, 'person head');
    render.addScene(this.scene);
  }

  advance(seconds: number): void {
    this.clock += seconds;
  }

  /** 튜닝 값을 재질에 쓴다 */
  sync(): void {
    const { forest, water } = TUNED;
    for (const m of [this.wall, this.water]) {
      m.set('clock', this.clock).set('tall', forest.tall).set('haze', forest.haze).set('vines', forest.vines).set('leaf', forest.leaf);
    }
    this.water.set('reflection', water.reflection).set('ripple', water.ripple);
    this.person.set('solid', forest.person);
  }
}
