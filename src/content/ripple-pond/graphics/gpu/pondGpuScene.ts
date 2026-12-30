import { planeGeometry } from '../../../../lib/geometry';
import { FieldParticles, STREAK_MATERIAL, streakMesh } from '../../../../lib/particles';
import type { RenderContext } from '../../../../lib/render';
import { Material, Mesh, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { VectorField } from '../../../../lib/vectorField';
import { TUNED } from '../../tuning';
import { POND_MATERIAL } from './pondMaterial';
import { MAX_RAIN, RainSplashes } from './rainSplashes';

/** 빗줄기가 내리는 상자: 바닥(y = 0)이 물 높이다. 카메라 앞쪽 */
const RAIN_BOX = { min: [-4, 0, -9], max: [4, 4.5, 0.5] } as const;

/**
 * 못의 장면: 판 하나와 물 재질, 빗줄기 파티클. 파티클(`lib/particles`)은 아래로 향하는 균일한 벡터 필드를 타고 떨어지고,
 * 물에 닿은 자리를 `RainSplashes`가 모아 재질이 그 자리에서 물결을 퍼뜨린다.
 */
export class PondGpuScene {
  readonly scene = new Scene('ripple-pond');
  readonly particles: FieldParticles;
  readonly splashes: RainSplashes;
  private readonly water: Material;
  private readonly streaks: Mesh;
  private clock = 0;

  constructor(render: RenderContext) {
    installShading(render);
    render.materials.register(POND_MATERIAL);
    render.materials.register(STREAK_MATERIAL);
    this.water = new Material(POND_MATERIAL.name, {}, 'pond water').setBuffer('splashes', null);
    const plane = planeGeometry({ width: 400, height: 400 }).rotateX(-Math.PI / 2);
    plane.label = 'pond plane';
    this.scene.add(new Mesh(plane, this.water, 'pond'));

    const field = new VectorField({ size: [2, 2, 2], min: [...RAIN_BOX.min], max: [...RAIN_BOX.max] }).fill(() => [0, -1, 0]);
    this.particles = new FieldParticles(render.buffers, {
      field,
      motion: { speed: TUNED.rain.fallSpeed, response: 0.05, life: [1000, 1000], spawn: 0.98 },
      count: TUNED.rain.count,
      warmup: 40,
    });
    this.splashes = new RainSplashes(render.buffers, this.particles);
    // 물결을 모으는 기능이 파티클 걸음보다 먼저 돈다
    render.enable(this.splashes);
    render.enable(this.particles);
    this.water.setBuffer('splashes', this.splashes.splashes);
    this.streaks = streakMesh(this.particles, 'rain streaks');
    this.scene.add(this.streaks);
    render.addScene(this.scene);
  }

  /** 시계와 파티클을 `seconds`만큼 진행한다 */
  advance(seconds: number): void {
    this.clock += seconds;
    this.splashes.clock = this.clock;
    this.particles.advance(seconds);
    this.splashes.advance(seconds);
  }

  /** 튜닝 값을 재질과 파티클에 쓴다 */
  sync(): void {
    const { rain, water, scenery } = TUNED;
    const count = Math.min(rain.count, MAX_RAIN);
    this.particles.count = this.streaks.instanceCount = count;
    this.particles.motion = { speed: rain.fallSpeed, response: 0.05, life: [1000, 1000], spawn: 0.98 };
    for (const name of ['slow', 'mid', 'fast'] as const) this.streaks.material.set(name, rain.streakColor);
    this.streaks.material
      .set('speedRange', [0, 10])
      .set('brightness', rain.streakBrightness)
      .set('width', 0.012)
      .set('trail', 0.07)
      .set('fade', 0.05);
    this.water
      .set('clock', this.clock)
      .set('reach', rain.reach)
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
