import { Geometry } from '../../../../lib/geometry';
import type { Vec3 } from '../../../../lib/math/math';
import { Material, Mesh, Node } from '../../../../lib/scene';
import type { WeatherFrame } from '../../objects/weather';
import { TUNED } from '../../tuning';
import { RAIN_MATERIAL, SPLASH_MATERIAL } from './rainTypes';

/** 사각형 (폭 -1~1, 아래 0 → 위 1) 두 삼각형 */
const CORNERS = new Float32Array([-1, 0, 1, 0, 1, 1, -1, 0, 1, 1, -1, 1]);

/** 카메라 둘레에 떨어지는 빗줄기와 바닥에 튀는 물. 자리는 정점 셰이더가 인스턴스 번호로 정하고, 지붕 아래면 접는다 */
export class RainParts {
  readonly node = new Node('sponza rain');
  private readonly streaks = this.quads(new Material(RAIN_MATERIAL.name, {}, 'sponza rain streaks'), 2);
  private readonly splashes = this.quads(new Material(SPLASH_MATERIAL.name, {}, 'sponza rain splashes'), 1);
  private fall = 0;
  private lastTime: number | null = null;

  constructor() {
    this.node.visible = false;
  }

  private quads(material: Material, renderOrder: number): Mesh {
    const mesh = new Mesh(new Geometry(material.label).setAttribute('position', CORNERS, 2), material, material.label);
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrder;
    this.node.add(mesh);
    return mesh;
  }

  /** `light`: 빗방울이 되비치는 하늘빛 (노출을 곱한 선형 밝기) */
  sync(weather: WeatherFrame, light: Vec3): void {
    const r = TUNED.rain;
    const dt = this.lastTime === null ? 0 : weather.time - this.lastTime;
    this.lastTime = weather.time;
    this.node.visible = weather.rain > 0;
    if (!this.node.visible) return;
    const height = r.above + r.below;
    this.fall = (this.fall + r.fallSpeed * dt) % (height * 60);
    this.streaks.instanceCount = Math.round(r.count * weather.rain);
    this.streaks.material
      .set('boxMin', [-r.radius, -r.below, -r.radius])
      .set('boxSize', [r.radius * 2, height, r.radius * 2])
      .set('fall', this.fall)
      .set('fallJitter', r.fallJitter)
      .set('slant', [...r.slant])
      .set('length', r.fallSpeed * r.streakSeconds)
      .set('width', r.width * (0.7 + 0.3 * weather.rain))
      .set('opacity', r.opacity)
      .set('color', [light[0] * r.brightness, light[1] * r.brightness, light[2] * r.brightness]);
    this.splashes.instanceCount = Math.round(r.splashes * weather.rain);
    this.splashes.material
      .set('radius', r.splashRadius)
      .set('size', r.splashSize)
      .set('time', weather.time)
      .set('opacity', r.splashOpacity)
      .set('color', [light[0] * r.brightness, light[1] * r.brightness, light[2] * r.brightness]);
  }
}
