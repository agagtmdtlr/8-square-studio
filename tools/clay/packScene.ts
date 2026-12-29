import { type GltfJson, writeGlb } from '../../src/lib/gltf';
import type { Material, Node } from '../../src/lib/scene';
import { Mesh } from '../../src/lib/scene';

/**
 * 장면 나무를 GLB 하나로 굽는다 (docs/content/claySet.md "세트 파일", docs/content/interviewStudio.md "스튜디오 파일"). 노드 이름과 자리, 메시의 꼭짓점 자리·법선·색(칠한 것만)·색인, 재질 이름만 담는다.
 * - 꼭짓점 값은 줄이지 않는다 (실수 32비트 그대로): 빚은 모양과 비트까지 같다. 자리·법선·색이 같은 꼭짓점만 하나로 묶는다.
 * - uv는 뺀다: 점토와 공용 PBR의 무늬는 물체 좌표에서 나온다.
 * - 메시를 합치지 않는다: 손자국이 메시마다 제 좌표로 찍혀 합치면 자리가 달라진다.
 */
export function packScene(root: Node): ArrayBuffer {
  const nodes: Record<string, unknown>[] = [];
  const meshes: Record<string, unknown>[] = [];
  const materials: { name: string }[] = [];
  const accessors: Record<string, unknown>[] = [];
  const bufferViews: Record<string, unknown>[] = [];
  const chunks: Uint8Array[] = [];
  const materialIndex = new Map<Material, number>();
  const meshIndex = new Map<string, number>();
  let size = 0;

  const accessor = (array: Float32Array | Uint16Array | Uint32Array, count: number, extra: Record<string, unknown>): number => {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    bufferViews.push({ buffer: 0, byteOffset: size, byteLength: bytes.length });
    chunks.push(bytes);
    size += (bytes.length + 3) & ~3;
    const componentType = array instanceof Float32Array ? 5126 : array instanceof Uint16Array ? 5123 : 5125;
    return accessors.push({ bufferView: bufferViews.length - 1, componentType, count, ...extra }) - 1;
  };

  const materialOf = (material: Material): number => {
    let index = materialIndex.get(material);
    if (index === undefined) materialIndex.set(material, (index = materials.push({ name: material.label }) - 1));
    return index;
  };

  const meshOf = (mesh: Mesh): number => {
    const welded = weld(mesh.geometry);
    const material = materialOf(mesh.material);
    // 같은 모양과 재질이면 (도넛의 설탕 알갱이) 한 번만 담는다
    const key = `${material}/${[welded.position, welded.normal, ...(welded.color ? [welded.color] : []), welded.index].map((a) => Buffer.from(a.buffer).toString('base64')).join('/')}`;
    let index = meshIndex.get(key);
    if (index === undefined) {
      const count = welded.position.length / 3;
      const [min, max] = bounds(welded.position);
      const attributes: Record<string, number> = { POSITION: accessor(welded.position, count, { type: 'VEC3', min, max }), NORMAL: accessor(welded.normal, count, { type: 'VEC3' }) };
      if (welded.color) attributes.COLOR_0 = accessor(welded.color, count, { type: 'VEC3' });
      const indices = accessor(welded.index, welded.index.length, { type: 'SCALAR' });
      meshIndex.set(key, (index = meshes.push({ name: mesh.name, primitives: [{ attributes, indices, material }] }) - 1));
    }
    return index;
  };

  const walk = (node: Node): number => {
    const json: Record<string, unknown> = { name: node.name };
    const index = nodes.push(json) - 1;
    if (node.position.some((v) => v !== 0)) json.translation = [...node.position];
    if (node.quaternion.some((v, k) => v !== (k === 3 ? 1 : 0))) json.rotation = [...node.quaternion];
    if (node.scale.some((v) => v !== 1)) json.scale = [...node.scale];
    if (node instanceof Mesh) json.mesh = meshOf(node);
    if (node.children.length > 0) json.children = node.children.map(walk);
    return index;
  };

  const roots = root.children.map(walk);
  const bin = new Uint8Array(size);
  bufferViews.forEach((view, i) => bin.set(chunks[i], view.byteOffset as number));
  return writeGlb({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: roots }], nodes, meshes, materials, accessors, bufferViews, buffers: [{ byteLength: size }] } as unknown as GltfJson, bin);
}

/** 값이 모두 똑같은 꼭짓점을 하나로 묶는다. 삼각형과 그 차례는 그대로다 */
function weld(geometry: Mesh['geometry']): { position: Float32Array; normal: Float32Array; color: Float32Array | null; index: Uint16Array | Uint32Array } {
  if (!geometry.index) throw new Error(`${geometry.name}: 색인이 없는 모양은 굽지 않습니다`);
  const sources = ['position', 'normal', 'color'].filter((name) => geometry.attributes.has(name)).map((name) => geometry.attribute(name).array);
  const welded: number[][] = sources.map(() => []);
  const seen = new Map<string, number>();
  const target = new Uint32Array(geometry.vertexCount);
  for (let i = 0; i < target.length; i++) {
    const values = sources.map((array) => [array[i * 3], array[i * 3 + 1], array[i * 3 + 2]]);
    const key = values.join();
    let at = seen.get(key);
    if (at === undefined) {
      seen.set(key, (at = welded[0].length / 3));
      values.forEach((value, k) => welded[k].push(...value));
    }
    target[i] = at;
  }
  const index = Array.from(geometry.index, (i) => target[i]);
  const [position, normal, color] = welded.map((values) => new Float32Array(values));
  return { position, normal, color: color ?? null, index: position.length / 3 < 65535 ? new Uint16Array(index) : new Uint32Array(index) };
}

function bounds(position: Float32Array): [number[], number[]] {
  const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  position.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v);
    max[i % 3] = Math.max(max[i % 3], v);
  });
  return [min, max];
}
