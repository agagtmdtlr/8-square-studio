import { Geometry, planeGeometry } from '../../../../lib/geometry';
import { ShadowFeature, type RenderContext } from '../../../../lib/render';
import { Material, Mesh, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import type { CrumpleCloth } from '../../objects/cloth';
import { ClothSurface } from '../../objects/clothSurface';
import { applyHoloLook, CLOTH_MATERIAL, FLOOR_MATERIAL, HOLO_TYPES } from './holoTypes';

/** 바닥 판 한 변 (카메라에서 멀어지면 배경으로 녹아들어 가장자리가 보이지 않는다) */
const FLOOR_SIZE = 40;

/**
 * 홀로그래피 천 장면 (docs/content/holo.md "그리기 길"): 천 메시 하나(시뮬레이션 점을 매끄럽게 이은 면 `ClothSurface`)와 바닥 판 하나, 해 그림자.
 * 천은 그림자를 드리우고 받는다(접힌 겹 아래가 어둡다). 바닥은 받기만 한다. 면은 프레임마다 다시 잰다.
 */
export class HoloGpuScene {
  readonly scene = new Scene('holo');
  private readonly geometry: Geometry;
  private readonly surface: ClothSurface;
  private readonly cloth: CrumpleCloth;
  /** 그린 천 모양 (`CrumpleCloth.version`) */
  private drawn = -1;
  private readonly clothMesh: Mesh;
  private readonly floorMesh: Mesh;

  constructor(render: RenderContext, cloth: CrumpleCloth) {
    installShading(render);
    for (const type of HOLO_TYPES) render.materials.register(type);
    this.cloth = cloth;
    // 그리는 면의 배열을 그대로 감싼다 (`sync`가 `markChanged`로 알린다)
    this.surface = new ClothSurface(cloth.pos, cloth.count);
    this.geometry = new Geometry();
    this.geometry.label = 'holo cloth';
    this.geometry.setAttribute('position', this.surface.positions, 3);
    this.geometry.setAttribute('normal', this.surface.normals, 3);
    this.geometry.setAttribute('uv', this.surface.uvs, 2);
    this.geometry.setIndex(this.surface.index());

    this.clothMesh = new Mesh(this.geometry, new Material(CLOTH_MATERIAL.name, {}, 'holo cloth'), 'cloth');
    this.clothMesh.castShadow = this.clothMesh.receiveShadow = true;
    const floorShape = planeGeometry({ width: FLOOR_SIZE, height: FLOOR_SIZE }).rotateX(-Math.PI / 2);
    floorShape.label = 'holo floor';
    this.floorMesh = new Mesh(floorShape, new Material(FLOOR_MATERIAL.name, {}, 'holo floor'), 'floor');
    this.floorMesh.receiveShadow = true;
    this.scene.add(this.floorMesh, this.clothMesh);
    // 그림자는 카메라가 보는 천 둘레만 덮는다. 앞뒤 면을 모두 깊이에 그려 얇은 천이 빛을 새지 않게 한다
    render.enable(new ShadowFeature({ area: { center: [0, 0, -0.1], radius: 2.5 }, cull: 'none' }));
    render.addScene(this.scene);
  }

  /** 이번 프레임의 천 모양과 재질 값을 쓴다 */
  sync(time: number): void {
    if (this.drawn !== this.cloth.version) {
      this.drawn = this.cloth.version;
      this.surface.update();
      this.geometry.markChanged();
    }
    applyHoloLook(this.clothMesh.material, this.floorMesh.material, time);
  }
}
