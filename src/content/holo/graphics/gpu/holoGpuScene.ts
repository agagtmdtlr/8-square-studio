import { Geometry, planeGeometry } from '../../../../lib/geometry';
import { ShadowFeature, type RenderContext } from '../../../../lib/render';
import { Material, Mesh, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { gridIndex, surfaceSide, type ClothShape } from '../../objects/cloth';
import { ClothSim } from './clothSim';
import { applyHoloLook, CLOTH_MATERIAL, FLOOR_MATERIAL, HOLO_TYPES } from './holoTypes';

/** 바닥 판 한 변 (카메라에서 멀어지면 배경으로 녹아들어 가장자리가 보이지 않는다) */
const FLOOR_SIZE = 40;

/**
 * 홀로그래피 천 장면 (docs/content/holo.md "그리기 길"): 천 메시 하나(GPU 시뮬레이션 `ClothSim`이 쓴 면)와 바닥 판 하나, 해 그림자.
 * 천은 그림자를 드리우고 받는다(접힌 겹 아래가 어둡다). 바닥은 받기만 한다.
 */
export class HoloGpuScene {
  readonly scene = new Scene('holo');
  readonly sim: ClothSim;
  private readonly clothMesh: Mesh;
  private readonly floorMesh: Mesh;

  constructor(render: RenderContext, cloth: ClothShape) {
    installShading(render);
    for (const type of HOLO_TYPES) render.materials.register(type);
    this.sim = new ClothSim(render.buffers, cloth);
    // 꼭짓점은 면 버퍼의 번호와 천 위 자리(uv)만 갖는다. 자리와 법선은 셰이더가 버퍼에서 읽는다
    const side = surfaceSide(cloth.count);
    const grid = new Float32Array(side * side * 3);
    for (let k = 0; k < side * side; k++) grid.set([k, (k % side) / (side - 1), Math.floor(k / side) / (side - 1)], k * 3);
    const geometry = new Geometry('holo cloth').setAttribute('position', grid, 3).setIndex(gridIndex(side));
    this.clothMesh = new Mesh(geometry, new Material(CLOTH_MATERIAL.name, {}, 'holo cloth').setBuffer('surface', this.sim.surface), 'cloth');
    this.clothMesh.frustumCulled = false;
    this.clothMesh.castShadow = this.clothMesh.receiveShadow = true;
    const floorShape = planeGeometry({ width: FLOOR_SIZE, height: FLOOR_SIZE }).rotateX(-Math.PI / 2);
    floorShape.label = 'holo floor';
    this.floorMesh = new Mesh(floorShape, new Material(FLOOR_MATERIAL.name, {}, 'holo floor'), 'floor');
    this.floorMesh.receiveShadow = true;
    this.scene.add(this.floorMesh, this.clothMesh);
    // 그림자보다 먼저 켠다: 천을 먼저 계산해야 그림자가 같은 모양을 본다
    render.enable(this.sim);
    // 그림자는 카메라가 보는 천 둘레만 덮는다. 앞뒤 면을 모두 깊이에 그려 얇은 천이 빛을 새지 않게 한다
    render.enable(new ShadowFeature({ area: { center: [0, 0, -0.1], radius: 2.5 }, cull: 'none' }));
    render.addScene(this.scene);
  }

  /** 이번 프레임의 재질 값을 쓴다 */
  sync(time: number): void {
    applyHoloLook(this.clothMesh.material, this.floorMesh.material, time);
  }
}
