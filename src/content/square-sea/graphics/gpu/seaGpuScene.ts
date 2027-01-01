import { planeGeometry } from '../../../../lib/geometry';
import { normalize } from '../../../../lib/math/math';
import type { RenderContext } from '../../../../lib/render';
import { Material, Mesh, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { CELL, TANK_CELLS, type Tank } from '../../tank';
import { TUNED } from '../../tuning';
import { SEA_MATERIAL } from './seaMaterial';
import type { SimView, SimViewInfo } from './simView';
import { WaterSim } from './waterSim';
import { PAD } from './waterSim.wgsl';

/** 네모난 바다의 장면: 화면 전체 판 하나와 물 시뮬레이션 (docs/content/squareSea.md) */
export class SeaGpuScene {
  readonly scene = new Scene('square-sea');
  readonly water: WaterSim;
  /** 시뮬레이션 보기 (단계 보기에서만) */
  readonly view: SimView | null;
  private readonly material: Material;

  constructor(render: RenderContext, view?: { readonly SimView: typeof SimView; readonly info: SimViewInfo }) {
    installShading(render);
    render.materials.register(SEA_MATERIAL);
    this.water = new WaterSim(render.buffers);
    render.enable(this.water);
    this.material = new Material(SEA_MATERIAL.name, {}, 'square sea').setBuffer('field', this.water.field).setBuffer('floorLight', this.water.floor).setBuffer('duck', this.water.duck);
    const plane = planeGeometry({ width: 2, height: 2 });
    plane.label = 'sea screen';
    const mesh = new Mesh(plane, this.material, 'sea');
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.view = view ? new view.SimView(render, this.scene, this.water, view.info) : null;
    render.addScene(this.scene);
  }

  /** 수조의 상태와 튜닝 값을 시뮬레이션과 재질에 쓴다 */
  sync(tank: Tank): void {
    const { environment: e, water: w, tank: t, motion: m, duck: k } = TUNED;
    const sun = normalize(e.sunDirection);
    const { input } = this.water;
    const { stir } = tank;
    input.force = tank.force;
    // 수조 좌표(m, 바닥 한가운데)를 칸 좌표로
    input.stirOrigin = [stir.origin[0] / CELL + TANK_CELLS[0] / 2 + PAD, stir.origin[1] / CELL + PAD, stir.origin[2] / CELL + TANK_CELLS[2] / 2 + PAD];
    input.stirDirection = stir.direction;
    input.stirVelocity = stir.velocity;
    input.stirHold = stir.hold;
    input.stirRadius = m.stirRadius / CELL;
    input.stiffness = m.stiffness;
    input.viscosity = m.viscosity;
    input.sun = tank.turnIn(sun);
    input.refraction = w.refraction;
    input.smoothing = m.smoothing;
    input.duckWeight = k.weight;
    this.view?.sync(tank);
    const [x, y, z] = tank.axes;
    this.material
      .set('axisX', x)
      .set('axisY', y)
      .set('axisZ', z)
      .set('center', tank.center)
      .set('sun', sun)
      .set('sunColor', e.sunColor)
      .set('skyHigh', e.skyHigh)
      .set('skyLow', e.skyLow)
      .set('softbox', e.softbox)
      .set('absorption', w.absorption)
      .set('depthTint', w.depthTint)
      .set('scatter', w.scatter)
      .set('cloudiness', w.cloudiness)
      .set('refraction', w.refraction)
      .set('caustics', w.caustics)
      .set('tile', t.tile)
      .set('grout', t.grout)
      .set('edge', t.edge)
      .set('duckColor', k.color)
      .set('beakColor', k.beak)
      .set('duckGloss', k.gloss);
  }
}
