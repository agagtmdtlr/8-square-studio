import { describe, expect, it } from 'vitest';
import { SETS } from '../../src/content/interview-studio/sets.ts';
import { StudioModel } from '../../src/content/interview-studio/graphics/gpu/studioModel.ts';
import { BASE_GROUPS, CLAYS, SET_GROUPS, VIEW_COLORS } from '../../src/content/interview-studio/studioLook.ts';
import { buildStudioBase, buildStudioSet } from '../../src/content/interview-studio/studioParts.ts';
import { packScene } from '../clay/packScene.ts';

const FILES = { base: buildStudioBase(), ...Object.fromEntries(SETS.filter((s) => s.key !== 'paper').map((s) => [s.key, buildStudioSet(s.key)])) };
const KNOWN = [...Object.keys(CLAYS), 'floor', 'wall', 'lens', 'paper', 'lamp face', 'camera body', 'plaster', 'brick', 'cloth', 'shade', 'curtain', ...Object.keys(VIEW_COLORS).map((layer) => `outside ${layer}`)];

describe('인터뷰 스튜디오 파일', () => {
  it.each(Object.entries(FILES))('%s: 구운 파일에서 꺼낸 메시가 빚은 것과 똑같고, 무리와 재질의 이름을 씬이 안다', (name, made) => {
    const model = new StudioModel(packScene(made));
    if (name === 'base') expect(made.children.map((group) => group.name)).toEqual([...BASE_GROUPS]);
    for (const group of made.children) {
      if (name !== 'base') expect(SET_GROUPS).toContain(group.name);
      const names = [];
      const read = model.meshes(group.name, (material) => (names.push(material), null));
      expect(read.map((m) => m.name)).toEqual(group.children.map((m) => m.name));
      group.children.forEach((mesh, k) => {
        expect(KNOWN).toContain(names[k]);
        expect(names[k]).toBe(mesh.material.label);
        expect([...read[k].position]).toEqual([...mesh.position].map(Number));
        const [a, b] = [mesh.geometry, read[k].geometry];
        expect(b.index.length, mesh.name).toBe(a.index.length);
        expect(b.attributes.has('color'), mesh.name).toBe(a.attributes.has('color'));
        let different = 0;
        for (const key of ['position', 'normal', 'color'].filter((attribute) => a.attributes.has(attribute))) {
          const [p, q] = [a.attribute(key).array, b.attribute(key).array];
          for (let c = 0; c < a.index.length; c++) for (let j = 0; j < 3; j++) if (p[a.index[c] * 3 + j] !== q[b.index[c] * 3 + j]) different++;
        }
        expect(different, mesh.name).toBe(0);
      });
    }
  });
});
