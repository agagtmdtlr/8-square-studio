import { describe, expect, it } from 'vitest';
import { headlessGpu, loadDawn } from './headless';
import { VoxelGi, voxelColor, VoxelScene } from '../../src/lib/gi';
import { RenderContext } from '../../src/lib/render';
import { Scene } from '../../src/lib/scene';
import { FlyCamera } from '../../src/lib/camera/flyCamera';
import { flowFieldView } from '../../src/content/flow-field';
import type { Vec3 } from '../../src/lib/math/math';

type Quad = readonly [Vec3, Vec3, Vec3, Vec3];

/** 장면을 자리 잡을 때까지 모은 뒤 프로브 값을 읽는다 (docs/lib/gi.md "확인") */
async function settle(quads: readonly Quad[], albedo: number, lighting: { sunDirection: Vec3; sun: Vec3; sky: Vec3 }, box: readonly [Vec3, Vec3]) {
  const errors: string[] = [];
  const gpu = await headlessGpu(32, 32, errors);
  const render = new RenderContext(gpu, { onError: (e) => errors.push(String(e)) });
  render.addScene(new Scene('gi'));
  const voxels = new VoxelScene(box[0], box[1], 0.25);
  for (const [a, b, c, d] of quads) {
    voxels.addTriangle(a, b, c, voxelColor([albedo, albedo, albedo]));
    voxels.addTriangle(a, c, d, voxelColor([albedo, albedo, albedo]));
  }
  const gi = new VoxelGi(render.buffers, { spacing: 1, rays: 64 });
  render.enable(gi);
  gi.setScene(voxels);
  gi.setLighting(lighting);
  const view = flowFieldView(new FlyCamera([0, 0, 5]), 1);
  for (let i = 0; i < 400 && gi.steps < 96; i++) {
    render.render(view);
    await new Promise((r) => setTimeout(r, 2));
  }
  const source = render.buffers.get(gi.probes)!;
  const read = gpu.device.createBuffer({ size: source.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = gpu.device.createCommandEncoder();
  encoder.copyBufferToBuffer(source.gpu, 0, read, 0, source.size);
  gpu.device.queue.submit([encoder.finish()]);
  await read.mapAsync(GPUMapMode.READ);
  const data = new Float32Array(read.getMappedRange().slice(0));
  expect(errors).toEqual([]);
  render.dispose();
  /** 자리가 든 프로브의 `row`번 값 */
  return (p: Vec3, row: number) => {
    const c = p.map((v, k) => Math.floor((v - gi.probeMin[k]) / gi.spacing));
    const at = (c[0] + gi.probeSize[0] * (c[1] + gi.probeSize[1] * c[2])) * 24 + row * 4;
    return [...data.slice(at, at + 4)];
  };
}

describe.skipIf(!(await loadDawn()))('실시간 간접광', () => {
  it('넓은 바닥 위에서는 아래에서 (색 × 해)만큼 튕긴 빛이 오고, 위로 하늘이 보인다', async () => {
    const s = 20;
    const probe = await settle([[[-s, 0, -s], [s, 0, -s], [s, 0, s], [-s, 0, s]]], 0.5, { sunDirection: [0, 1, 0], sun: [2, 2, 2], sky: [0, 0, 0] }, [[-s, -0.3, -s], [s, 4, s]]);
    const [mean, , up] = probe([0, 1.2, 0], 0);
    // 아래 반구가 고르게 1이면 평균 0.5, 방향 평균 −0.25: 아래를 향한 면이 1을 받는다
    expect(mean - 2 * up).toBeGreaterThan(0.85);
    expect(mean - 2 * up).toBeLessThan(1.05);
    expect(probe([0, 1.2, 0], 3)[0]).toBeCloseTo(0.5, 1);
  });

  it('막힌 상자 안에는 빛이 새지 않고, 위가 트인 상자 안의 빛은 여러 번 튕겨 한 번보다 밝다', async () => {
    const walls = (lid: boolean): Quad[] => {
      const [a, b] = [0.5, 4.5];
      const quads: Quad[] = [
        [[a, a, a], [b, a, a], [b, a, b], [a, a, b]],
        [[a, a, a], [b, a, a], [b, b, a], [a, b, a]],
        [[a, a, b], [b, a, b], [b, b, b], [a, b, b]],
        [[a, a, a], [a, a, b], [a, b, b], [a, b, a]],
        [[b, a, a], [b, a, b], [b, b, b], [b, b, a]],
      ];
      if (lid) quads.push([[a, b, a], [b, b, a], [b, b, b], [a, b, b]]);
      return quads;
    };
    const light = { sunDirection: [0, 1, 0] as Vec3, sun: [1, 1, 1] as Vec3, sky: [1, 1, 1] as Vec3 };
    const box = [[0, 0, 0], [5, 6, 5]] as const;
    const closed = await settle(walls(true), 0.8, light, box);
    expect(closed([2.5, 2.5, 2.5], 0)[0]).toBeLessThan(1e-3);
    const bright = (await settle(walls(false), 0.8, light, box))([2.5, 2.5, 2.5], 0)[0];
    const dim = (await settle(walls(false), 0.4, light, box))([2.5, 2.5, 2.5], 0)[0];
    expect(bright).toBeGreaterThan(dim * 2.3);
  });
});
