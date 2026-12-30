import { planeGeometry } from '../../../../lib/geometry';
import type { RenderContext } from '../../../../lib/render';
import { Material, Mesh, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { TUNED } from '../../tuning';
import { POND_MATERIAL } from './pondMaterial';

/** 못의 장면: 판 하나와 물 재질. 물결과 비침은 모두 재질 셰이더가 그린다 */
export class PondGpuScene {
  readonly scene = new Scene('ripple-pond');
  private readonly water: Material;

  constructor(render: RenderContext) {
    installShading(render);
    render.materials.register(POND_MATERIAL);
    this.water = new Material(POND_MATERIAL.name, {}, 'pond water');
    const plane = planeGeometry({ width: 400, height: 400 }).rotateX(-Math.PI / 2);
    plane.label = 'pond plane';
    this.scene.add(new Mesh(plane, this.water, 'pond'));
    render.addScene(this.scene);
  }

  /** 튜닝 값을 재질에 쓴다 */
  sync(): void {
    const { rain, water, scenery } = TUNED;
    this.water
      .set('rain', rain.activity)
      .set('strength', rain.strength)
      .set('depth', water.depth)
      .set('tileSize', water.tileSize)
      .set('brightness', water.brightness)
      .set('reflection', water.reflection)
      .set('moss', water.moss)
      .set('sky', scenery.sky)
      .set('treeX', scenery.treeX)
      .set('leaf', scenery.leaf);
  }
}
