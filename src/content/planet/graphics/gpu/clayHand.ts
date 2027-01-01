import { CLAY_MATERIAL } from '../../../../lib/clay';
import { buildGltfScene, parseGlb, readMaterials } from '../../../../lib/gltf';
import type { RenderContext } from '../../../../lib/render';
import { Material, Node, type Mesh } from '../../../../lib/scene';
import { SURFACE_KINDS } from '../../../../lib/shading/surfaceKinds';
import { HAND_YAW } from '../../hand';
import type { TUNED } from '../../tuning';

/** 모델(`tools/blender/planetHand.py`)의 재질 이름 */
type Part = 'hand' | 'sleeve';

/**
 * 행성을 밑에서 집은 점토 손 (docs/content/planet/hand.md): 모델을 받아 손자국 점토 재질을 입혀 단다.
 * 모델은 행성 가운데가 원점이고 반지름 1이 단위라 돌리기만 한다. 받기 전이나 실패하면 비어 있다.
 */
export class ClayHand {
  readonly node = new Node('planet-hand');
  meshes: readonly Mesh[] = [];
  private readonly materials: Record<Part, Material>;
  private disposed = false;

  /** `load`가 없으면 (시험) 손을 받지 않는다. `onReady`는 단 뒤 한 번 부른다 (그림자를 다시 그리게) */
  constructor(render: RenderContext, load: (() => Promise<ArrayBuffer>) | null, onError: (error: unknown) => void, onReady: () => void) {
    render.materials.register(CLAY_MATERIAL);
    const clay = (part: Part) => new Material(CLAY_MATERIAL.name, { surface: SURFACE_KINDS.clay, metersPerUnit: 0.9, seamless: 1 }, `planet ${part}`).define('SURFACE', true);
    this.materials = { hand: clay('hand'), sleeve: clay('sleeve') };
    this.node.setRotation(0, HAND_YAW, 0);
    load?.()
      .then((bytes) => {
        if (this.disposed) return;
        this.adopt(bytes);
        onReady();
      })
      .catch((error: unknown) => {
        if (!this.disposed) onError(error);
      });
  }

  /** 튜닝 값을 재질에 쓴다 */
  sync(look: (typeof TUNED)['hand']): void {
    this.node.visible = look.enabled;
    this.materials.hand.set('baseColor', look.skin).set('prints', look.prints);
    this.materials.sleeve.set('baseColor', look.sleeve).set('prints', look.prints);
  }

  dispose(): void {
    this.disposed = true;
  }

  private adopt(bytes: ArrayBuffer): void {
    const doc = parseGlb(bytes);
    const materials = readMaterials(doc).map(({ name }) => {
      const material = this.materials[name as Part];
      if (!material) throw new Error(`손 모델의 재질 ${name}을 모릅니다`);
      return material;
    });
    const model = buildGltfScene(doc, (index) => materials[index], 'planet hand parts');
    this.meshes = model.parts.map(({ mesh }) => mesh);
    for (const mesh of this.meshes) mesh.castShadow = mesh.receiveShadow = true;
    this.node.add(model.root);
  }
}
