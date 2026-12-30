import { describe, expect, it } from 'vitest';
import { buildSetParts } from '../../src/content/clay-set/setParts.ts';
import { LAMP_NODES, SET_MATERIALS, SHADOWLESS } from '../../src/content/clay-set/setLook.ts';
import { buildGltfScene, parseGlb, readMaterials } from '../../src/lib/gltf/index.ts';
import { packScene } from '../clay/packScene.ts';

const meshesOf = (root) => {
  const found = [];
  root.updateWorld(true);
  root.traverse((node) => node.kind === 'mesh' && found.push(node));
  return found;
};

describe('점토 촬영장 세트 파일', () => {
  const parts = buildSetParts();
  const doc = parseGlb(packScene(parts));
  const names = readMaterials(doc).map((m) => m.name);
  const model = buildGltfScene(doc, () => null);
  const [made, read] = [meshesOf(parts), meshesOf(model.root)];

  it('구운 파일을 다시 읽으면 삼각형마다 자리와 법선이 빚은 것과 똑같다', () => {
    expect(model.skipped).toEqual([]);
    expect(read.length).toBe(made.length);
    made.forEach((mesh, k) => {
      const [a, b] = [mesh.geometry, read[k].geometry];
      expect(read[k].parent.name).toBe(mesh.name);
      expect(names[model.parts[k].material]).toBe(mesh.material.label);
      expect([...read[k].world], mesh.name).toEqual([...mesh.world]);
      expect(b.index.length, mesh.name).toBe(a.index.length);
      let different = 0;
      for (const key of ['position', 'normal']) {
        const [p, q] = [a.attribute(key).array, b.attribute(key).array];
        for (let c = 0; c < a.index.length; c++) for (let j = 0; j < 3; j++) if (p[a.index[c] * 3 + j] !== q[b.index[c] * 3 + j]) different++;
      }
      expect(different, mesh.name).toBe(0);
    });
  });

  it('씬이 이름으로 찾는 재질과 작업등 노드, 그림자 없는 것이 파일에 있다', () => {
    for (const name of names) expect(Object.keys(SET_MATERIALS)).toContain(name);
    const nodes = [...model.nodes.values()].map((node) => node.name);
    for (const name of [...Object.values(LAMP_NODES), ...SHADOWLESS]) expect(nodes).toContain(name);
  });
});
