import { buildGltfScene, parseGlb, readMaterials } from '../../../../lib/gltf';
import { Material, Mesh } from '../../../../lib/scene';
import type { StudioMaterial } from '../../studioLook';

/** 받은 스튜디오 파일 하나 (docs/content/interviewStudio.md "스튜디오 파일"): 무리 이름으로 메시를 꺼낸다 */
export class StudioModel {
  private readonly groups = new Map<string, readonly Mesh[]>();

  constructor(bytes: ArrayBuffer) {
    const doc = parseGlb(bytes);
    const named = readMaterials(doc).map(({ name }) => new Material('named', {}, name));
    for (const group of buildGltfScene(doc, (index) => named[index], 'studio file').root.children)
      this.groups.set(group.name, group.children.map((node) => new Mesh((node.children[0] as Mesh).geometry, (node.children[0] as Mesh).material, node.name).setPosition(...node.position)));
  }

  /** 무리의 메시를 새로 지어 준다. 같은 무리를 여러 번 꺼내면 모양을 나눠 쓴다 */
  meshes(group: string, material: (name: StudioMaterial) => Material): Mesh[] {
    return (this.groups.get(group) ?? []).map((made) => {
      const mesh = new Mesh(made.geometry, material(made.material.label as StudioMaterial), made.name).setPosition(...made.position);
      mesh.receiveShadow = true;
      return mesh;
    });
  }
}
