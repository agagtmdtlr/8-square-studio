import { describe, expect, it } from 'vitest';
import { boxGeometry } from '../geometry';
import { Material, Node, Skeleton, SkinnedMesh } from '../scene';
import { boneBounds } from './boneBounds';

describe('뼈가 움직이는 살의 상자', () => {
  /** 위 반은 머리 뼈, 아래 반은 몸 뼈를 따르는 상자 */
  const body = () => {
    const geometry = boxGeometry({ width: 1, height: 2, depth: 1, heightSegments: 2 });
    const position = geometry.attribute('position').array;
    const count = geometry.vertexCount;
    const index = new Float32Array(count * 4);
    const weight = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      index[i * 4] = position[i * 3 + 1] > 0.5 ? 1 : 0;
      weight[i * 4] = 1;
    }
    geometry.setAttribute('skinIndex', index, 4).setAttribute('skinWeight', weight, 4);
    const spine = new Node('Spine');
    const head = new Node('mixamo:Head').setPosition(0, 3, 0);
    const root = new Node('root').add(spine.add(head));
    root.updateWorld(true);
    return new SkinnedMesh(geometry, new Material('pbr'), new Skeleton([spine, head]));
  };

  it('이름이 맞는 뼈가 옮긴 자리에서 잰다', () => {
    const found = boneBounds([body()], /head/i)!;
    expect(found.min).toEqual([-0.5, 4, -0.5]);
    expect(found.max).toEqual([0.5, 4, 0.5]);
    // 아래 뼈도 함께 센다
    expect(boneBounds([body()], /spine/i)!.min[1]).toBeCloseTo(-1, 6);
  });

  it('맞는 뼈가 없으면 null', () => {
    expect(boneBounds([body()], /hand/i)).toBeNull();
    expect(boneBounds([], /head/i)).toBeNull();
  });
});
