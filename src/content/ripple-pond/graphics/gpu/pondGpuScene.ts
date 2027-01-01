import { planeGeometry, sphereGeometry, type Geometry } from '../../../../lib/geometry';
import { FieldParticles, STREAK_MATERIAL, streakMesh } from '../../../../lib/particles';
import type { RenderContext } from '../../../../lib/render';
import { Material, Mesh, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { VectorField } from '../../../../lib/vectorField';
import { courtyardGeometry } from '../../objects/courtyard';
import { POOL } from '../../objects/layout';
import { pondPlants } from '../../objects/plants';
import { TUNED } from '../../tuning';
import { COURTYARD_MATERIALS, LEAF_MATERIAL, SKY_MATERIAL, SOLID_MATERIAL } from './courtyardMaterial';
import { POND_MATERIAL } from './pondMaterial';
import { MAX_RAIN, RainSplashes } from './rainSplashes';

/** 빗줄기가 내리는 상자: 못 전체. 바닥(y = 0)이 물 높이다 */
const RAIN_BOX = { min: [POOL.minX, 0, POOL.minZ], max: [POOL.maxX, 6.5, POOL.maxZ] } as const;
/** 상자에 든 타원체보다 넓게 뿌려 못 모서리에도 떨어지게 한다 (상자 밖은 다시 난다) */
const RAIN_SPREAD = 1.2;

/**
 * 못의 장면: 물 판, 둘레의 안뜰(담·화단·나무·하늘), 빗줄기 파티클. 안뜰은 한 번 더 뒤집어 물 밑에 그리고 물 재질이 그 그림을 읽는다.
 * 파티클(`lib/particles`)은 아래로 향하는 균일한 벡터 필드를 타고 떨어지고,
 * 물에 닿은 자리를 `RainSplashes`가 모아 재질이 그 자리에서 물결을 퍼뜨린다.
 */
export class PondGpuScene {
  readonly scene = new Scene('ripple-pond');
  readonly particles: FieldParticles;
  readonly splashes: RainSplashes;
  private readonly water: Material;
  private readonly courtyard: Material[] = [];
  private readonly streaks: Mesh;
  private clock = 0;

  constructor(render: RenderContext) {
    installShading(render);
    render.materials.register(POND_MATERIAL);
    render.materials.register(STREAK_MATERIAL);
    this.water = new Material(POND_MATERIAL.name, {}, 'pond water').setBuffer('splashes', null);
    const plane = planeGeometry({ width: POOL.maxX - POOL.minX, height: POOL.maxZ - POOL.minZ }).rotateX(-Math.PI / 2);
    plane.label = 'pond plane';
    const pond = new Mesh(plane, this.water, 'pond').setPosition((POOL.minX + POOL.maxX) / 2, 0, (POOL.minZ + POOL.maxZ) / 2);
    // 빗줄기(같은 반투명 통)보다 먼저 덮는다
    pond.renderOrder = -1;
    this.scene.add(pond);

    for (const type of COURTYARD_MATERIALS) render.materials.register(type);
    const add = (name: string, geometry: Geometry, type: { name: string }, mirror: number) => {
      const material = new Material(type.name, {}, name).set('mirror', mirror);
      const mesh = new Mesh(geometry, material, name);
      mesh.frustumCulled = false;
      this.courtyard.push(material);
      this.scene.add(mesh);
    };
    const plants = pondPlants();
    const walls = courtyardGeometry();
    for (const mirror of [0, 1]) {
      const label = mirror ? ' mirror' : '';
      add(`courtyard${label}`, walls, SOLID_MATERIAL, mirror);
      add(`limbs${label}`, plants.limbs, SOLID_MATERIAL, mirror);
      add(`leaves${label}`, plants.leaves, LEAF_MATERIAL, mirror);
    }
    add('sky', sphereGeometry({ radius: 1, widthSegments: 32, heightSegments: 16 }), SKY_MATERIAL, 0);

    const field = new VectorField({ size: [2, 2, 2], min: [...RAIN_BOX.min], max: [...RAIN_BOX.max] }).fill(() => [0, -1, 0]);
    this.particles = new FieldParticles(render.buffers, {
      field,
      motion: { speed: TUNED.rain.fallSpeed, response: 0.05, life: [1000, 1000], spawn: RAIN_SPREAD },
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
    this.particles.motion = { speed: rain.fallSpeed, response: 0.05, life: [1000, 1000], spawn: RAIN_SPREAD };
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
      .set('chop', rain.chop)
      .set('depth', water.depth)
      .set('tileSize', water.tileSize)
      .set('brightness', water.brightness)
      .set('reflection', water.reflection)
      .set('moss', water.moss);
    for (const material of this.courtyard) {
      material.set('clock', this.clock).set('sky', scenery.sky).set('wind', scenery.wind).set('lamp', scenery.lamp).set('wall', scenery.wall).set('leaf', scenery.leaf);
    }
  }
}
