import { coneGeometry } from '../../../../lib/geometry';
import { length, quatFromUnitVectors, scale, type Vec3 } from '../../../../lib/math/math';
import { FieldParticles, STREAK_MATERIAL, streakMesh } from '../../../../lib/particles';
import type { RenderContext } from '../../../../lib/render';
import { InstanceSet, Material, type Mesh, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { FIELD_HALF_SIZE, type FieldSequence } from '../../fields';
import { TUNED } from '../../tuning';

/** 처음 보일 때 미리 흘려 둘 걸음 수 (3초쯤) */
const WARMUP_STEPS = 60;

const H = FIELD_HALF_SIZE;
const BOUNDS = { min: [-H, -H, -H], max: [H, H, H] } as const;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 파티클과 필드 화살표의 장면. 시뮬레이션은 기능(`FieldParticles`)이, 그리기는 재질 `particle-streak`이 한다 */
export class FlowFieldGpuScene {
  readonly scene = new Scene('flow-field');
  readonly particles: FieldParticles;
  arrowsVisible: boolean = TUNED.arrows.visible;
  /** 가운데 한 장(z = 0)의 화살표만 놓는다 (단계 보기) */
  arrowSlice = false;
  private readonly streaks: Mesh;
  private readonly arrows: InstanceSet;
  /** 화살표를 마지막으로 놓은 때의 필드 판과 튜닝 값 */
  private arrowsKey = '';

  constructor(
    render: RenderContext,
    private readonly fields: FieldSequence,
  ) {
    // 후처리 모듈이 공용 조각(`color` 따위)을 부른다
    installShading(render);
    render.materials.register(STREAK_MATERIAL);
    this.particles = new FieldParticles(render.buffers, { field: fields.field, motion: TUNED.flow, count: TUNED.flow.count, warmup: WARMUP_STEPS });
    // 모양마다 필드 상자가 달라도 파티클이 노니는 곳은 하나다
    this.particles.bounds = BOUNDS;
    render.enable(this.particles);
    this.streaks = streakMesh(this.particles);
    // 밑면이 원점에 오는 가는 원뿔: +Y가 벡터 방향
    const cone = coneGeometry({ radius: 0.09, height: 1, radialSegments: 6 }).translate(0, 0.5, 0);
    cone.label = 'field arrow';
    this.arrows = new InstanceSet(cone, new Material('unlit', {}, 'field arrows'), ['instanceMatrix'], 1331, 'field arrows');
    this.scene.add(this.arrows, this.streaks);
    render.addScene(this.scene);
  }

  advance(seconds: number): void {
    this.particles.advance(seconds);
  }

  /** 튜닝 값을 재질과 시뮬레이션에 쓰고, 필드가 바뀌었으면 화살표를 다시 놓는다 */
  sync(): void {
    const { flow, streak, surface } = TUNED;
    const { fields, particles } = this;
    const share = fields.surfaceShare;
    particles.field = fields.field;
    particles.next = fields.next;
    particles.blend = fields.blend;
    // 풀려난 만큼 오래 살아 표면에서 멀리까지 떠난다
    const roam = 1 + 1.5 * flow.freedom * share;
    particles.motion = { speed: mix(flow.speed, surface.speed, share), response: mix(flow.response, surface.response, share), life: [mix(flow.life[0], surface.life[0], share) * roam, mix(flow.life[1], surface.life[1], share) * roam], spawn: flow.spawn, freedom: flow.freedom };
    this.particles.count = this.streaks.instanceCount = flow.count;
    for (const name of ['slow', 'mid', 'fast', 'speedRange', 'brightness', 'width', 'trail', 'fade'] as const) this.streaks.material.set(name, streak[name]);
    for (const name of ['keyDirection', 'ambient', 'rim', 'key', 'lit'] as const) this.streaks.material.set(name, surface[name]);
    for (const name of ['trail', 'fade'] as const) this.streaks.material.set(name, mix(streak[name], surface[name], share));
    this.placeArrows();
  }

  private placeArrows(): void {
    const { perAxis, size, color, opacity } = TUNED.arrows;
    if (!this.arrowsVisible) {
      this.arrows.setCount(0);
      this.arrowsKey = '';
      return;
    }
    this.arrows.material.set('color', color).set('opacity', opacity);
    const key = `${this.fields.name}/${this.fields.changing}/${this.fields.blend}/${perAxis}/${size}`;
    if (key === this.arrowsKey) return;
    this.arrowsKey = key;
    const layers = this.arrowSlice ? 1 : perAxis;
    const count = perAxis ** 2 * layers;
    this.arrows.setCount(count);
    const { min, max } = BOUNDS;
    for (let i = 0; i < count; i++) {
      const at = [i % perAxis, Math.floor(i / perAxis) % perAxis, Math.floor(i / perAxis ** 2)];
      // 상자 면에 붙지 않게 칸 가운데에 놓는다
      const position = at.map((n, k) => min[k] + ((max[k] - min[k]) * (n + 0.5)) / perAxis) as [number, number, number];
      if (this.arrowSlice) position[2] = 0;
      const v = this.fields.sample(position);
      const l = length(v);
      const direction: Vec3 = l > 1e-5 ? scale(v, 1 / l) : [0, 1, 0];
      this.arrows.setMatrix(i, position, quatFromUnitVectors([0, 1, 0], direction), size * (0.25 + 0.75 * Math.min(1.5, l)));
    }
  }
}
