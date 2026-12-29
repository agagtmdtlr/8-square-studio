import { assetUrl } from '../assets/assetUrl';
import { bindAnimation, buildGltfScene, decodeImage, type GltfClip, type GltfMaterialInfo, gltfTextures, parseGlb, readAnimations, readMaterials } from '../gltf';
import type { Vec3 } from '../math/math';
import { Material, Node } from '../scene';
import { PBR_MATERIAL } from '../shading/wgsl';
import type { ImageTexture } from '../texture';
import { boneBounds, type BoneBounds } from './boneBounds';
import { createYouthActs, type YouthActs } from './youthActs';

/** 모델의 의자 밑면 가운데 (미터, y 위) */
const YOUTH_BASE: Vec3 = [0, 0.359, 0.0275];

/** 청년 모델(리소스 `clay-set/youth`)을 받는다 */
export const fetchClayYouth = (): Promise<ArrayBuffer> =>
  fetch(assetUrl('clay-set/youth')).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`clay-set/youth: ${r.status}`))));

/**
 * 의자에 앉아 커피를 마시는 점토 청년 (docs/lib/clay.md "점토 청년"). `node`를 장면에 달고 자리를 정하면 모델을 받은 뒤 나타난다.
 * 원점은 의자 밑면 가운데, 앞이 +Z, 단위는 미터다. 그림자를 드리우고 받는다.
 */
export class ClayYouth {
  readonly node = new Node('youth');
  /** 모델을 받아 달았거나 실패를 알린 뒤 풀린다 */
  readonly ready: Promise<void>;
  /** 동작 차례 (모델을 받은 뒤) */
  private acts: YouthActs | null = null;
  private idle: GltfClip | null = null;
  private drink: GltfClip | null = null;
  private disposed = false;
  /** 쉬는 자세의 온몸·머리·두 손이 있는 상자 (`node` 기준, 미터). 모델을 받기 전이거나 뼈 이름으로 찾지 못하면 `null` */
  body: BoneBounds | null = null;
  head: BoneBounds | null = null;
  hands: BoneBounds | null = null;

  /** `onPose`는 자세가 바뀔 때마다 부른다 (그림자 다시 그리기) */
  constructor(
    model: () => Promise<ArrayBuffer>,
    onError: (error: unknown) => void,
    private readonly onPose: () => void = () => {},
  ) {
    this.ready = model()
      .then((bytes) => this.adopt(bytes))
      .catch((error: unknown) => onError(error));
  }

  /** `dt`초 나아간다 */
  step(dt: number): void {
    if (!this.acts || !this.idle || !this.drink) return;
    const { act, seconds, from, weight } = this.acts.step(dt);
    if (from !== null) this.idle.pose(from);
    (act === 'sip' ? this.drink : this.idle).pose(seconds, weight);
    this.onPose();
  }

  /** 바로 한 모금 마신다. 이미 마시는 중이거나 모델이 아직 없으면 false */
  sip(): boolean {
    return this.acts?.sip() ?? false;
  }

  /** 늦게 온 모델을 버린다 */
  dispose(): void {
    this.disposed = true;
  }

  private async adopt(bytes: ArrayBuffer): Promise<void> {
    const doc = parseGlb(bytes);
    const infos = readMaterials(doc);
    const textures = await gltfTextures(doc, infos, decodeImage, { anisotropy: 8, label: 'clay youth', slots: ['baseColor', 'normal'] });
    if (this.disposed) return;
    const made = infos.map((info) => youthMaterial(info, textures));
    const model = buildGltfScene(doc, () => made[0], 'clay youth');
    for (const part of model.parts) {
      if (!made[part.material]) throw new Error('청년 모델에 재질이 없는 메시가 있습니다');
      part.mesh.material = made[part.material];
      part.mesh.castShadow = part.mesh.receiveShadow = true;
    }
    model.root.setPosition(-YOUTH_BASE[0], -YOUTH_BASE[1], -YOUTH_BASE[2]);
    const animations = readAnimations(doc);
    const clip = (name: string): GltfClip => {
      const found = animations.find((a) => a.name === name);
      if (!found) throw new Error(`청년 모델에 동작 ${name}이 없습니다`);
      return bindAnimation(found, model);
    };
    this.idle = clip('Idle');
    this.drink = clip('Sip');
    this.idle.pose(0);
    model.root.updateWorld(true);
    const meshes = model.parts.map((part) => part.mesh);
    this.body = boneBounds(meshes, /^/);
    this.head = boneBounds(meshes, /head/i);
    this.hands = boneBounds(meshes, /hand/i);
    this.acts = createYouthActs(this.idle.duration, this.drink.duration);
    this.node.add(model.root);
    this.onPose();
  }
}

/** glTF 재질 → 공용 PBR (모델에 든 바탕·노멀 그림). 천에는 보풀 광택을 얹는다 */
function youthMaterial(info: GltfMaterialInfo, textures: ReadonlyMap<number, ImageTexture>): Material {
  const material = new Material(PBR_MATERIAL.name, { baseColor: [info.baseColor[0], info.baseColor[1], info.baseColor[2]], roughness: info.roughness, metallic: 0 }, `youth ${info.name}`);
  const map = info.baseColorTexture && textures.get(info.baseColorTexture.image);
  if (map) material.setTexture('map', map).define('MAP', true);
  const normal = info.normalTexture && textures.get(info.normalTexture.image);
  if (normal) material.setTexture('normalMap', normal).define('NORMAL_MAP', true).set('normalScale', info.normalScale);
  if (info.name.startsWith('Cloth_')) material.define('SHEEN', true).set('sheen', [0.06, 0.06, 0.06]).set('sheenRoughness', 0.6);
  return material;
}
