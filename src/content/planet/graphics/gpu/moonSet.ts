import { icosahedronGeometry, mergeVertices, type Geometry } from '../../../../lib/geometry';
import { add, type Vec3 } from '../../../../lib/math/math';
import { Material, Mesh, Node } from '../../../../lib/scene';
import { PBR_MATERIAL } from '../../../../lib/shading/wgsl';
import { moonAt, moonSurface } from '../../moon';
import type { Swing } from '../../swing';
import type { TUNED } from '../../tuning';
import { CordSet } from './cordSet';

/** 달 한 덩이 (반지름 1): 고르게 나눈 정이십면체를 분화구대로 민다 */
function moonGeometry(): Geometry {
  const geometry = mergeVertices(icosahedronGeometry({ radius: 1, detail: 48 }).deleteAttribute('normal').deleteAttribute('uv'));
  const position = geometry.attribute('position');
  const color = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const at: Vec3 = [position.get(i, 0), position.get(i, 1), position.get(i, 2)];
    const { radius, shade } = moonSurface(at);
    position.setXYZ(i, at[0] * radius, at[1] * radius, at[2] * radius);
    color.fill(shade, i * 3, i * 3 + 3);
  }
  return geometry.setAttribute('color', color, 3).markChanged().computeVertexNormals();
}

/** 얇은 실에 매단 달 (docs/content/planet/hanging.md "달") */
export class MoonSet {
  readonly node = new Node('planet-moon');
  private readonly material = new Material(PBR_MATERIAL.name, { roughness: 0.95 }, 'planet moon');
  private readonly ball = new Mesh(moonGeometry(), this.material, 'planet-moon-ball');
  readonly cord: CordSet;

  /** 실의 도형(반지름·높이 1, 바닥이 원점)과 재질은 행성의 실과 나눠 쓴다 */
  constructor(cord: Geometry, cordMaterial: Material) {
    this.cord = new CordSet(cord, cordMaterial, 'planet-moon-cord');
    this.ball.castShadow = this.ball.receiveShadow = true;
    this.node.add(this.ball, this.cord);
  }

  /** 크기·자리·실 굵기가 바뀌었거나 행성이나 달이 흔들린다 */
  place(look: (typeof TUNED)['moon'], thickness: number, swing: Swing): void {
    const rest = moonAt(look);
    this.ball
      .setPosition(...swing.toPlanet(add(rest, swing.moon.offset)))
      .setQuaternion(swing.moonRotation)
      .setScale(look.size, look.size, look.size);
    this.cord.lay(swing.moon.cord(rest, look.size * 0.95).map((point) => swing.toPlanet(point)), thickness);
  }

  sync(look: (typeof TUNED)['moon'], cordShown: boolean, shown: boolean): void {
    this.node.visible = look.enabled && shown;
    this.cord.visible = cordShown;
    this.material.set('baseColor', look.color);
  }
}
