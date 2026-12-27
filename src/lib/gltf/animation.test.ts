import { describe, expect, it } from 'vitest';
import { Material } from '../scene';
import { bindAnimation, buildGltfScene, keyAt, parseGlb, readAnimations, writeGlb, type GltfJson } from '.';

/** 노드 하나(셰이프 키 하나인 삼각형)가 1초 동안 옮기고, y축으로 90도 돌고, 셰이프 키를 켜는 모델 */
function movingGlb(): ArrayBuffer {
  const h = Math.SQRT1_2;
  const parts = [
    [0, 0, 0, 1, 0, 0, 0, 1, 0], // 0 자리
    [0, 0, 1, 0, 0, 1, 0, 0, 1], // 1 셰이프 키
    [0, 1], // 2 시각
    [0, 0, 0, 2, 4, 6], // 3 옮기기
    // 4 돌리기: 둘째 열쇠는 부호를 뒤집은 같은 회전 (짧은 호로 가야 한다)
    [0, 0, 0, 1, 0, -h, 0, -h],
    [0, 1], // 5 무게
    [1, 1, 1, 3, 3, 3], // 6 크기 (STEP)
  ];
  const types = ['VEC3', 'VEC3', 'SCALAR', 'VEC3', 'VEC4', 'SCALAR', 'VEC3'];
  const sizes: Record<string, number> = { SCALAR: 1, VEC3: 3, VEC4: 4 };
  const all = new Float32Array(parts.flat());
  let offset = 0;
  const bufferViews = parts.map((p) => {
    const view = { buffer: 0, byteOffset: offset, byteLength: p.length * 4 };
    offset += p.length * 4;
    return view;
  });
  const json: GltfJson = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'body', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, targets: [{ POSITION: 1 }] }], extras: { targetNames: ['open'] } }],
    accessors: parts.map((p, i) => ({ bufferView: i, componentType: 5126, count: p.length / sizes[types[i]], type: types[i] })),
    bufferViews,
    buffers: [{ byteLength: all.byteLength }],
    animations: [
      {
        name: 'Move',
        channels: [
          { sampler: 0, target: { node: 0, path: 'translation' } },
          { sampler: 1, target: { node: 0, path: 'rotation' } },
          { sampler: 2, target: { node: 0, path: 'weights' } },
          { sampler: 3, target: { node: 0, path: 'scale' } },
          { sampler: 4, target: { node: 0, path: 'scale' } },
        ],
        samplers: [
          { input: 2, output: 3 },
          { input: 2, output: 4, interpolation: 'LINEAR' },
          { input: 2, output: 5 },
          { input: 2, output: 6, interpolation: 'STEP' },
          { input: 2, output: 6, interpolation: 'CUBICSPLINE' },
        ],
      },
    ],
  };
  return writeGlb(json, new Uint8Array(all.buffer));
}

function setup() {
  const doc = parseGlb(movingGlb());
  const scene = buildGltfScene(doc, () => new Material('pbr', {}));
  const [animation] = readAnimations(doc);
  return { animation, clip: bindAnimation(animation, scene), node: scene.nodes.get(0)!, morphs: scene.parts[0].morphs! };
}

describe('glTF 동작', () => {
  it('시각이 드는 열쇠와 몫을 찾고, 범위 밖이면 끝 열쇠다', () => {
    const times = [0, 1, 3, 4];
    expect(keyAt(times, -1)).toEqual({ key: 0, mix: 0 });
    expect(keyAt(times, 2)).toEqual({ key: 1, mix: 0.5 });
    expect(keyAt(times, 3)).toEqual({ key: 2, mix: 0 });
    expect(keyAt(times, 9)).toEqual({ key: 3, mix: 0 });
  });

  it('자리·회전·셰이프 키는 사이를 잇고 STEP은 앞 열쇠 값을 지킨다', () => {
    const { clip, node, morphs } = setup();
    expect(clip.duration).toBe(1);
    clip.pose(0.5);
    expect([...node.position]).toEqual([1, 2, 3]);
    expect(node.quaternion[1]).toBeCloseTo(Math.sin(Math.PI / 8), 6);
    expect(node.quaternion[3]).toBeCloseTo(Math.cos(Math.PI / 8), 6);
    expect(morphs.influences).toEqual([0.5]);
    expect([...node.scale]).toEqual([1, 1, 1]);
    clip.pose(1);
    expect([...node.scale]).toEqual([3, 3, 3]);
  });

  it('몫을 주면 지금 자세에서 그만큼만 다가간다', () => {
    const { clip, node, morphs } = setup();
    clip.pose(0);
    clip.pose(1, 0.5);
    expect([...node.position]).toEqual([1, 2, 3]);
    expect(node.quaternion[1]).toBeCloseTo(Math.sin(Math.PI / 8), 6);
    expect(morphs.influences).toEqual([0.5]);
  });

  it('읽지 못하는 보간은 건너뛰고 적는다', () => {
    const { animation } = setup();
    expect(animation.channels).toHaveLength(4);
    expect(animation.skipped).toHaveLength(1);
  });
});
