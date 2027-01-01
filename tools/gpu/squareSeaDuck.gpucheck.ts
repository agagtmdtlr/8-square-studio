import { describe, expect, it } from 'vitest';
import { startCamera } from '../../src/content/square-sea';
import { DUCK_BULK } from '../../src/content/square-sea/graphics/gpu/waterSim.wgsl';
import { SeaGpuScene } from '../../src/content/square-sea/graphics/gpu/seaGpuScene';
import { Tank, TANK_CELLS } from '../../src/content/square-sea/tank';
import { TUNED } from '../../src/content/square-sea/tuning';
import { RenderContext } from '../../src/lib/render';
import { headlessGpu, loadDawn } from './headless';

async function readFloats(device: GPUDevice, buffer: GPUBuffer, bytes: number): Promise<Float32Array> {
  const copy = device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const encoder = device.createCommandEncoder();
  encoder.copyBufferToBuffer(buffer, 0, copy, 0, bytes);
  device.queue.submit([encoder.finish()]);
  await copy.mapAsync(GPUMapMode.READ);
  const out = new Float32Array(copy.getMappedRange().slice(0));
  copy.destroy();
  return out;
}

/** 고무 오리가 첫 물결에 떠올라 바로 서서 떠 있나 (docs/content/squareSea.md "고무 오리") */
describe.skipIf(!(await loadDawn()))('네모난 바다의 고무 오리', () => {
  it('첫 물결에 떠오르고, 흔들어도 바로 서며, 수조를 벗어나지 않는다', async () => {
    const errors: string[] = [];
    const gpu = await headlessGpu(64, 64, errors);
    const render = new RenderContext(gpu, { onError: (e) => errors.push(String(e)) });
    const scene = new SeaGpuScene(render);
    const tank = new Tank();
    const camera = startCamera();
    const e = TUNED.environment;
    const view = { camera: camera.view(e.fovDegrees, 0.05, 60), environment: { lightDirection: e.sunDirection, lightColor: e.sunColor, skyColor: e.skyHigh, groundColor: e.skyLow, background: [0, 0, 0] as [number, number, number] } };
    scene.sync(tank);
    while (render.render(view).pending > 0) await new Promise((r) => setTimeout(r, 5));
    const log: string[] = [];
    /** 몸의 윗방향이 수조의 위와 이루는 정도 (1이면 바로 섰다) */
    const look = async () => {
      const s = await readFloats(gpu.device, scene.water.duckState!.gpu, 96);
      const [x, , z] = [s[4], s[5], s[6]];
      return { at: [s[0] - 2, s[1] - 2, s[2] - 2], up: 1 - 2 * (x * x + z * z), speed: Math.hypot(s[8], s[9], s[10]), spin: Math.hypot(s[12], s[13], s[14]) / 6 };
    };
    const run = async (seconds: number) => {
      const seen: Awaited<ReturnType<typeof look>>[] = [];
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        tank.step(1 / 60, { degrees: TUNED.motion.rockDegrees, seconds: TUNED.motion.rockSeconds, gravity: TUNED.motion.gravity });
        scene.sync(tank);
        scene.water.advance(1 / 60);
        render.render(view);
        if (i % 30 === 29) {
          const now = await look();
          seen.push(now);
          log.push(`${now.at.map((v) => v.toFixed(1)).join(' ')} 위 ${now.up.toFixed(2)} 속도 ${now.speed.toFixed(2)} 회전 ${now.spin.toFixed(3)}`);
        }
      }
      return seen;
    };
    await run(8);
    const calm = await run(4);
    tank.shove();
    const shaken = await run(3);
    if (process.env.DUCK_LOG) console.log(`부피 ${DUCK_BULK.volume} 관성 ${DUCK_BULK.inertia}\n${log.join('\n')}`);
    expect(errors).toEqual([]);
    const mean = (f: (s: (typeof calm)[number]) => number) => calm.reduce((sum, s) => sum + f(s), 0) / calm.length;
    // 물 높이는 약 21칸이고, 무게 중심은 수면 가까이에 있다
    expect(mean((s) => s.at[1])).toBeGreaterThan(16);
    expect(mean((s) => s.at[1])).toBeLessThan(25);
    expect(mean((s) => s.up)).toBeGreaterThan(0.8);
    for (const s of [...calm, ...shaken]) for (const a of [0, 1, 2]) {
      expect(s.at[a]).toBeGreaterThan(0);
      expect(s.at[a]).toBeLessThan(TANK_CELLS[a]);
    }
    render.dispose();
  });
});
