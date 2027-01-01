import { Geometry } from '../../../../lib/geometry';
import type { RenderContext } from '../../../../lib/render';
import { Material, Mesh, type Scene } from '../../../../lib/scene';
import type { OrbitSettings } from '../../../../lib/camera/orbitCamera';
import { CELL, TANK_CELLS, TANK_SIZE, TIME_PER_SECOND, type Tank } from '../../tank';
import { TUNED } from '../../tuning';
import { ARROWS_MATERIAL, CELLS_MATERIAL, DENSITY_MATERIAL, EDGES_MATERIAL, POINTS_MATERIAL, TOP } from './simView.wgsl';
import type { WaterSim } from './waterSim';
import { GRID, PAD } from './waterSim.wgsl';

type Part = 'points' | 'cells' | 'arrows' | 'density';

/** 시뮬레이션 보기 하나: 무엇을 그리고, 색이 무엇을 뜻하나 */
export interface SimViewInfo {
  readonly title: string;
  readonly parts: readonly Part[];
  readonly define?: string;
  /** 한 층만 본다. `near`는 칸 하나하나가 보이게 물결 가까이 다가간다 */
  readonly layer: boolean | 'near';
  /** 색의 작은 끝과 큰 끝에 적는 글 */
  readonly low: string;
  readonly high: string;
}

const METRES = CELL * TIME_PER_SECOND;

/** 단계 이름(`stages.ts`) → 보기. 기술 페이지의 시뮬레이션 단계들이다 */
export const SIM_VIEWS: Readonly<Record<string, SimViewInfo>> = {
  'sim-particles': { title: '입자의 빠르기', parts: ['points'], layer: false, low: '0', high: `${(TOP.speed * METRES).toFixed(1)} m/s` },
  'sim-mass': { title: '격자 한 층의 질량과 그 층의 입자', parts: ['cells', 'points'], define: 'VIEW_DOTS', layer: 'near', low: '0', high: `입자 ${TOP.mass.toFixed(1)}개` },
  'sim-pressure': { title: '입자의 압력 p', parts: ['points'], define: 'VIEW_PRESSURE', layer: false, low: '0', high: `${TOP.pressure}` },
  'sim-velocity': { title: '격자 한 층의 속도', parts: ['arrows'], layer: true, low: '0', high: `${(TOP.speed * METRES).toFixed(1)} m/s` },
  'sim-spin': { title: '입자가 든 회전 (C의 비대칭 부분)', parts: ['points'], define: 'VIEW_SPIN', layer: false, low: '0', high: `${TOP.spin}` },
  'sim-counts': { title: '번지기 전의 밀도 칸', parts: ['density'], define: 'VIEW_COUNTS', layer: true, low: '0', high: `${TOP.density}` },
  'sim-density': { title: '번진 뒤의 밀도 칸, 흰 줄이 수면', parts: ['density'], layer: true, low: '0', high: `${TOP.density}` },
};

/** 한 층을 볼 때는 정면으로 다가간다 */
export const simCamera = (view: SimViewInfo): Partial<OrbitSettings> =>
  view.layer === 'near' ? { target: [0.72, TANK_SIZE[1] * 0.37, 0], distance: 1.6, minDistance: 0.8, yaw: 0.1, pitch: 0.06 } : view.layer ? { target: [0, TANK_SIZE[1] * 0.46, 0], distance: 3.75, yaw: 0.16, pitch: 0.1 } : { distance: 4.9 };

const QUAD = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0];
const LINE = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
const ARROW = [-0.5, -0.12, 0, 0.1, -0.12, 0, 0.1, 0.12, 0, -0.5, -0.12, 0, 0.1, 0.12, 0, -0.5, 0.12, 0, 0.1, -0.42, 0, 0.5, 0, 0, 0.1, 0.42, 0];

/**
 * 시뮬레이션 버퍼를 그대로 그리는 디버그 보기 (docs/content/squareSea.md "시뮬레이션 보기"). CPU로 읽어 오지 않고 Vertex·Fragment Shader가
 * 입자·격자·밀도 칸 버퍼를 바로 읽는다. 단계 보기에서만 내려받고, 평소 장면에는 아무것도 더하지 않는다.
 */
export class SimView {
  /** 보는 층 (수조 안쪽 칸 번호, z) */
  layer = TANK_CELLS[2] / 2;
  private readonly materials: Material[] = [];

  constructor(render: RenderContext, scene: Scene, water: WaterSim, readonly info: SimViewInfo) {
    const add = (type: typeof POINTS_MATERIAL, shape: readonly number[], count: number, name: string): Material => {
      render.materials.register(type);
      const material = new Material(type.name, {}, name);
      const mesh = new Mesh(new Geometry(name).setAttribute('position', new Float32Array(shape), 3), material, name);
      mesh.frustumCulled = false;
      mesh.instanceCount = count;
      scene.add(mesh);
      this.materials.push(material);
      if (info.define && type.defines?.includes(info.define)) material.define(info.define, true);
      return material;
    };
    add(EDGES_MATERIAL, LINE, 12, 'sim edges');
    const perLayer = GRID[0] * GRID[1];
    if (info.parts.includes('cells')) add(CELLS_MATERIAL, QUAD, perLayer, 'sim cells').setBuffer('grid', water.grid);
    if (info.parts.includes('arrows')) add(ARROWS_MATERIAL, ARROW, perLayer, 'sim arrows').setBuffer('grid', water.grid);
    if (info.parts.includes('density')) add(DENSITY_MATERIAL, QUAD, 1, 'sim density').setBuffer('field', water.field).setBuffer('counts', water.counts);
    if (info.parts.includes('points')) add(POINTS_MATERIAL, QUAD, water.count, 'sim points').setBuffer('particles', water.particles);
  }

  sync(tank: Tank): void {
    const [x, y, z] = tank.axes;
    for (const material of this.materials) {
      material.set('axisX', x).set('axisY', y).set('axisZ', z).set('center', tank.center);
      material.set('slice', this.layer + PAD).set('flat', this.info.layer ? 1 : 0).set('stiffness', TUNED.motion.stiffness);
    }
  }
}
