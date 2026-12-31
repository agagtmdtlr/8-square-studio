import { describe, expect, it } from 'vitest';
import { holoCamera, holoEnvironment } from '../../src/content/holo';
import { HoloGpuScene } from '../../src/content/holo/graphics/gpu/holoGpuScene';
import { ClothShape, surfaceSide } from '../../src/content/holo/objects/cloth';
import { Hand, type HandPress } from '../../src/content/holo/objects/hand';
import { RenderContext } from '../../src/lib/render';
import { headlessGpu, loadDawn } from './headless';

const DT = 1 / 120;

/** 홀로그래피 천의 GPU 시뮬레이션이 구겨지고 펴지는지 본다 (docs/content/holo.md "천") */
describe.skipIf(!(await loadDawn()))('홀로그래피 천', () => {
  async function open() {
    const errors: string[] = [];
    const gpu = await headlessGpu(64, 64, errors);
    const render = new RenderContext(gpu, { onError: (e) => errors.push(String(e)) });
    const cloth = new ClothShape();
    const hand = new Hand();
    const scene = new HoloGpuScene(render, cloth);
    scene.sim.keepBacklog = true;
    const view = { camera: holoCamera(0), environment: holoEnvironment() };
    /** 걸음을 맡기고 다 풀려 모양을 읽어 올 때까지 그린다 */
    const run = async (seconds: number, press: HandPress | null | ((t: number) => HandPress)) => {
      // 펴기가 보는 `drift`가 늦지 않게 조금씩 나눠 흘린다
      const steps = Math.round(seconds / DT);
      for (let s = 0; s < steps; ) {
        for (let k = 0; k < 24 && s < steps; k++, s++) scene.sim.advance(hand.step(cloth, DT, typeof press === 'function' ? press(s * DT) : press));
        while (render.render(view).pending > 0) await new Promise((r) => setTimeout(r, 0));
      }
    };
    return { errors, gpu, render, cloth, hand, scene, run };
  }
  const raisedNear = (cloth: ClothShape, x: number, z: number, radius: number) => {
    let n = 0;
    for (let a = 0; a < cloth.pos.length; a += 4) if (cloth.pos[a + 1] > cloth.thickness + 0.02 && Math.hypot(cloth.pos[a] - x, cloth.pos[a + 2] - z) < radius) n++;
    return n;
  };

  it('끌면 주름이 솟고 손을 떼도 남으며, 모두 펴면 평평해지고, 멈추면 쉰다', async () => {
    const { errors, gpu, render, cloth, hand, scene, run } = await open();
    await run(0.5, null);
    const before = raisedNear(cloth, 0, 0, 0.6);
    await run(2, (t) => ({ mode: 'crumple', x: -0.3 + t * 0.3, z: 0 }));
    expect(cloth.highest()).toBeGreaterThan(0.08);
    await run(2, null);
    const kept = raisedNear(cloth, 0, 0, 0.6);
    expect(kept).toBeGreaterThan(before + 10);
    // 오래 두어도 구김이 가라앉지 않는다
    await run(10, null);
    expect(raisedNear(cloth, 0, 0, 0.6)).toBeGreaterThan(kept * 0.7);
    expect(cloth.pos.every(Number.isFinite)).toBe(true);
    expect(cloth.maxStretch()).toBeLessThan(1.15);

    // 그리는 면: 바닥 아래로 내려가지 않고 이웃 법선이 이어진다
    const side = surfaceSide(cloth.count);
    const surface = await readFloats(gpu.device, scene.sim.surfaceBuffer!.gpu, side * side * 8);
    let lowest = Infinity;
    let sharp = 0;
    for (let k = 0; k < side * side; k++) {
      lowest = Math.min(lowest, surface[k * 8 + 1]);
      if (k % side === 0) continue;
      const a = k * 8 + 4;
      if (surface[a] * surface[a - 8] + surface[a + 1] * surface[a - 7] + surface[a + 2] * surface[a - 6] < Math.cos(Math.PI / 6)) sharp++;
    }
    expect(lowest).toBeGreaterThan(cloth.thickness - 1e-5);
    expect(sharp / (side * side)).toBeLessThan(0.001);

    hand.flattenAll();
    await run(3, null);
    expect(raisedNear(cloth, 0, 0, 9)).toBe(0);
    await run(2, null);
    expect(scene.sim.resting).toBe(true);
    await run(0.5, { mode: 'crumple', x: 0, z: 0 });
    expect(scene.sim.resting).toBe(false);
    expect(cloth.highest()).toBeGreaterThan(0.05);
    expect(errors).toEqual([]);
    render.dispose();
  });

  it('펴기 붓은 지나간 자리만 편다', async () => {
    const { errors, render, cloth, run } = await open();
    await run(1.5, { mode: 'crumple', x: 0, z: 0 });
    await run(1.5, { mode: 'crumple', x: 1.4, z: 1.4 });
    await run(1, null);
    const crumpled = raisedNear(cloth, 0, 0, 0.3);
    expect(crumpled).toBeGreaterThan(5);
    await run(2, { mode: 'spread', x: 0, z: 0 });
    await run(0.5, null);
    expect(raisedNear(cloth, 0, 0, 0.3)).toBeLessThan(crumpled / 4);
    expect(raisedNear(cloth, 1.4, 1.4, 0.6)).toBeGreaterThan(5);
    expect(errors).toEqual([]);
    render.dispose();
  });
});

async function readFloats(device: GPUDevice, source: GPUBuffer, count: number): Promise<Float32Array> {
  const buffer = device.createBuffer({ size: count * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = device.createCommandEncoder();
  encoder.copyBufferToBuffer(source, 0, buffer, 0, count * 4);
  device.queue.submit([encoder.finish()]);
  await buffer.mapAsync(GPUMapMode.READ);
  return new Float32Array(buffer.getMappedRange().slice(0));
}
