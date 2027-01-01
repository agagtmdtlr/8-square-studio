import { icosahedronGeometry, mergeVertices, type Geometry } from '../../../../lib/geometry';
import type { Vec3 } from '../../../../lib/math/math';
import { Material, Mesh, Node } from '../../../../lib/scene';
import { PBR_MATERIAL } from '../../../../lib/shading/wgsl';
import { MOON_CORD, moonAt, moonSurface } from '../../moon';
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

/** 가는 꼰 실에 매단 달 (docs/content/planet/cord.md "달") */
export class MoonSet {
  readonly node = new Node('planet-moon');
  private readonly material = new Material(PBR_MATERIAL.name, { roughness: 0.95 }, 'planet moon');
  private readonly ball = new Mesh(moonGeometry(), this.material, 'planet-moon-ball');
  private readonly cord = new CordSet();

  constructor() {
    this.ball.castShadow = this.ball.receiveShadow = true;
    this.node.add(this.ball, this.cord.node);
  }

  /** 크기·자리·실이 바뀌었다 */
  rebuild(look: (typeof TUNED)['moon'], cord: (typeof TUNED)['cord']): void {
    this.node.setPosition(...moonAt(look));
    this.ball.setScale(look.size, look.size, look.size);
    this.cord.rebuild({ thickness: look.size * MOON_CORD, fuzz: cord.fuzz }, (direction) => moonSurface(direction).radius * look.size);
  }

  sync(look: (typeof TUNED)['moon'], cord: (typeof TUNED)['cord'], shown: boolean): void {
    this.node.visible = look.enabled && shown;
    this.material.set('baseColor', look.color);
    this.cord.sync({ ...cord, thickness: look.size * MOON_CORD });
  }
}
