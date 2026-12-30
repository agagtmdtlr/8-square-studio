import { boxGeometry, cylinderGeometry, planeGeometry, sphereGeometry } from '../../../lib/geometry';
import { quatFromAxisAngle, type Vec3 } from '../../../lib/math/math';
import { ShadowFeature, type RenderContext } from '../../../lib/render';
import { InstanceSet, Material, Mesh, Scene } from '../../../lib/scene';
import { installShading, PBR_MATERIAL } from '../../../lib/shading/wgsl';
import type { CameraView, FrameView } from '../../../runtime/frame';
import { cellAt, GRID, PALETTE, type PatternId, type Pointer, type Shape } from './patterns';

/** sRGB → 선형 (PBR 바탕색) */
const toLinear = (c: readonly number[]): [number, number, number] => {
  const f = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return [f(c[0]), f(c[1]), f(c[2])];
};

const BACKGROUND: Vec3 = [0.94, 0.91, 0.86];
const SUN: Vec3 = [-0.45, 0.8, 0.4];
/** 칸 간격 */
const PITCH = 1.12;

/**
 * 8×8 입체 격자를 공용 PBR(점토 표면)과 해 그림자로 그린다. 모양마다 인스턴스 묶음 하나 (최대 64개).
 * `sync`가 프레임마다 칸의 자세를 쓴다.
 */
export class GridGpuScene {
  readonly scene = new Scene('studio-grid');
  private readonly sets: Record<Shape, InstanceSet>;

  constructor(render: RenderContext) {
    installShading(render);
    const clay = () => new Material(PBR_MATERIAL.name, { roughness: 0.82, metallic: 0 }, 'studio clay').define('SURFACE', true).set('surface', 11);
    const make = (geometry: ReturnType<typeof boxGeometry>, name: string) => {
      geometry.label = `studio ${name}`;
      const set = new InstanceSet(geometry, clay(), ['instanceMatrix', 'instanceColor'], GRID * GRID, name);
      set.castShadow = true;
      set.receiveShadow = true;
      return set;
    };
    this.sets = {
      box: make(boxGeometry(), 'boxes'),
      sphere: make(sphereGeometry({ widthSegments: 32, heightSegments: 20 }), 'spheres'),
      cylinder: make(cylinderGeometry({ radiusTop: 0.5, radiusBottom: 0.5, height: 1, radialSegments: 32 }), 'cylinders'),
    };
    const floorShape = planeGeometry({ width: 60, height: 60 }).rotateX(-Math.PI / 2);
    floorShape.label = 'studio floor';
    const floor = new Mesh(floorShape, new Material(PBR_MATERIAL.name, { roughness: 0.95, baseColor: toLinear([0.93, 0.9, 0.84]) }, 'studio floor').define('SURFACE', true).set('surface', 5), 'floor');
    floor.receiveShadow = true;
    this.scene.add(floor, ...Object.values(this.sets));
    render.enable(new ShadowFeature({ area: { center: [0, 0, 0], radius: 9 } }));
    render.addScene(this.scene);
  }

  /** 이번 프레임의 칸 자세를 쓴다 */
  sync(pattern: PatternId, t: number, pointer: Pointer | null): void {
    const counts: Record<Shape, number> = { box: 0, sphere: 0, cylinder: 0 };
    for (let i = 0; i < GRID; i++) {
      for (let j = 0; j < GRID; j++) {
        const cell = cellAt(pattern, i, j, t, pointer);
        const set = this.sets[cell.shape];
        const k = counts[cell.shape]++;
        const x = (i - (GRID - 1) / 2) * PITCH;
        const z = (j - (GRID - 1) / 2) * PITCH;
        set.setMatrix(k, [x, cell.y, z], quatFromAxisAngle([0, 1, 0], cell.spin), [cell.size, cell.tall, cell.size]).setColor(k, toLinear(PALETTE[cell.color]));
      }
    }
    for (const shape of Object.keys(counts) as Shape[]) this.sets[shape].setCount(counts[shape]);
  }

  /** 격자 좌표(0~8)의 화면 위 위치를 격자 평면 광선으로 구하는 데 쓰는 칸 간격 */
  static readonly pitch = PITCH;

  /** 카메라와 빛. 격자가 화면 오른쪽에 오도록 보는 점을 왼쪽으로 옮긴다 */
  view(aspect: number): FrameView {
    const shift = aspect > 1.2 ? 3.3 : 0;
    const camera: CameraView = { position: [8 - shift, 12, 14.2], target: [-shift, 0.4, 0], up: [0, 1, 0], fovY: 0.62, near: 0.1, far: 80 };
    return {
      camera,
      environment: { lightDirection: SUN, lightColor: [1.1, 1.05, 0.98], skyColor: [0.5, 0.5, 0.52], groundColor: [0.3, 0.27, 0.24], background: BACKGROUND },
    };
  }
}
