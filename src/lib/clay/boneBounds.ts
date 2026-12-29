import type { Vec3 } from '../math/math';
import { SkinnedMesh, type Mesh, type Node } from '../scene';

export interface BoneBounds {
  readonly min: Vec3;
  readonly max: Vec3;
}

/**
 * 지금 자세에서 이름이 `name`에 맞는 뼈(와 그 아래 뼈)가 움직이는 살의 상자. 무게가 절반을 넘는 꼭짓점만 센다.
 * 뼈로 움직이는 메시는 지오메트리의 경계가 묶을 때의 것이라, 머리·손이 실제로 어디 있는지 알려면 이렇게 잰다 (한 번만 부른다).
 * 자리는 뼈의 월드 행렬이 선 공간이다: 부르기 전에 뿌리의 `updateWorld`를 부른다. 맞는 뼈나 꼭짓점이 없으면 `null`.
 */
export function boneBounds(meshes: readonly Mesh[], name: RegExp): BoneBounds | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const mesh of meshes) {
    if (!(mesh instanceof SkinnedMesh)) continue;
    const { bones } = mesh.skeleton;
    const own = bones.map((bone) => under(bone, name));
    if (!own.includes(true)) continue;
    const { attributes } = mesh.geometry;
    const index = attributes.get('skinIndex');
    const weight = attributes.get('skinWeight');
    const position = attributes.get('position');
    if (!index || !weight || !position) continue;
    const m = new Float32Array(bones.length * 16);
    mesh.writeBoneMatrices(m);
    for (let i = 0; i < mesh.geometry.vertexCount; i++) {
      let share = 0;
      let total = 0;
      for (let k = 0; k < 4; k++) {
        const w = weight.array[i * 4 + k];
        total += w;
        if (own[index.array[i * 4 + k]]) share += w;
      }
      if (share <= total / 2) continue;
      const [x, y, z] = [position.array[i * 3], position.array[i * 3 + 1], position.array[i * 3 + 2]];
      for (let axis = 0; axis < 3; axis++) {
        let at = 0;
        for (let k = 0; k < 4; k++) {
          const b = index.array[i * 4 + k] * 16;
          at += (weight.array[i * 4 + k] / total) * (m[b + axis] * x + m[b + 4 + axis] * y + m[b + 8 + axis] * z + m[b + 12 + axis]);
        }
        min[axis] = Math.min(min[axis], at);
        max[axis] = Math.max(max[axis], at);
      }
    }
  }
  return min[0] <= max[0] ? { min, max } : null;
}

const under = (bone: Node, name: RegExp): boolean => {
  for (let node: Node | null = bone; node; node = node.parent) if (name.test(node.name)) return true;
  return false;
};
