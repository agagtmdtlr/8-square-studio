import { describe, expect, it } from 'vitest';
import { voxelColor, VoxelScene } from '.';

describe('복셀 장면', () => {
  it('큰 삼각형도 구멍 없이 지나는 칸을 모두 채운다', () => {
    const scene = new VoxelScene([0, 0, 0], [8, 2, 8], 0.25);
    scene.addTriangle([0, 1, 0], [7.9, 1, 0], [0, 1, 7.9], voxelColor([1, 1, 1]));
    for (let x = 0.1; x < 7; x += 0.25) for (let z = 0.1; x + z < 7.5; z += 0.25) expect(scene.filled(x, 1.1, z)).toBe(true);
    expect(scene.filled(4, 0.5, 1)).toBe(false);
    expect(scene.filled(7.5, 1.1, 7.5)).toBe(false);
  });

  it('밖은 비어 있고, 벽에 닿은 천은 벽을 덮지 않는다', () => {
    const scene = new VoxelScene([0, 0, 0], [1, 1, 1], 0.25);
    const wall = voxelColor([0.5, 0.5, 0.5]);
    const at = [0.1, 0.1, 0.1] as const;
    scene.addTriangle(at, at, at, wall);
    scene.addTriangle(at, at, at, voxelColor([1, 0, 0], true));
    expect(scene.data[0]).toBe(wall);
    expect(scene.filled(-1, 0, 0)).toBe(false);
  });
});
