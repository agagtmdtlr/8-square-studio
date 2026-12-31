import { BufferUsage, type GpuBuffer, type GpuContext } from '../gpu';
import type { Vec3 } from '../math/math';
import type { RenderFeature } from '../render';
import { BufferRef } from '../scene';
import { Atmosphere } from './atmosphere';

/** 하늘 표: 해에서 돌아간 방위(0~π, 해 쪽이 촘촘하다) × 높이(0~90°, 지평선 쪽이 촘촘하다) */
export const WIDTH = 32;
export const HEIGHT = 20;

/** 해 하나로 정해지는 하늘빛. 대기 밖 해의 세기를 곱하기 전이다 */
export interface Daylight {
  /** 땅에 닿은 햇빛의 색과 세기 (대기 밖 1). 공용 PBR의 해 색 단위 */
  readonly sun: Vec3;
  /** 하늘 전체가 위를 향한 면에 주는 빛. 공용 PBR의 하늘 빛 단위 (`sun`과 같은 잣대) */
  readonly sky: Vec3;
}

/**
 * 대기산란 하늘 (docs/lib/sky.md): 해 방향이 바뀔 때만 CPU에서 하늘 표를 다시 풀어 저장 버퍼로 올린다. 프레임마다의 계산은 없다.
 * 하늘 재질은 `table`을 버퍼 자리에 꽂고 `SKY_TABLE_WGSL`의 `skyRadiance`로 읽는다. 해 색과 둘레 빛은 같은 표에서 나온다.
 */
export class SkyTable implements RenderFeature {
  readonly name = 'sky table';
  readonly table = new BufferRef('sky table');
  private readonly data = new Float32Array(WIDTH * HEIGHT * 4);
  private atmosphere: Atmosphere | null = null;
  private sunAt: Vec3 | null = null;
  private light: Daylight = { sun: [0, 0, 0], sky: [0, 0, 0] };
  private gpu: GpuContext | null = null;
  private buffer: GpuBuffer | null = null;

  constructor(private readonly buffers: Map<BufferRef, GpuBuffer>) {}

  /** 해 방향(단위 벡터)과 먼지 양의 하늘. 그대로면 지난 값을 돌려준다 */
  update(sun: Vec3, haze: number): Daylight {
    if (this.atmosphere?.haze !== haze) {
      this.atmosphere = new Atmosphere(haze);
      this.sunAt = null;
    }
    if (this.sunAt?.every((v, i) => Math.abs(v - sun[i]) < 1e-5)) return this.light;
    this.sunAt = sun;
    this.light = fillSky(this.atmosphere, sun, this.data);
    this.buffer?.write(this.data);
    return this.light;
  }

  attach(gpu: GpuContext): void {
    this.gpu = gpu;
    this.buffer = this.gpu.buffer(BufferUsage.STORAGE, this.data.byteLength, 'sky table');
    this.buffer.write(this.data);
    this.buffers.set(this.table, this.buffer);
  }

  detach(): void {
    this.buffers.delete(this.table);
    this.buffer?.destroy();
    this.gpu = this.buffer = null;
  }
}

/** 하늘 표를 채우고, 같은 표에서 해 색과 둘레 빛을 낸다. 휘도에 π를 곱해 공용 PBR의 단위(조도 / π)로 맞춘다 */
export function fillSky(atmosphere: Atmosphere, sun: Vec3, data: Float32Array): Daylight {
  const flat = Math.hypot(sun[0], sun[2]);
  const [sx, sz] = flat > 1e-5 ? [sun[0] / flat, sun[2] / flat] : [1, 0];
  const sky = [0, 0, 0];
  let weight = 0;
  for (let j = 0; j < HEIGHT; j++) {
    const v = j / (HEIGHT - 1);
    const elevation = (v * v * Math.PI) / 2;
    const [up, out] = [Math.sin(elevation), Math.cos(elevation)];
    for (let i = 0; i < WIDTH; i++) {
      const u = i / (WIDTH - 1);
      const around = u * u * Math.PI;
      const [c, s] = [Math.cos(around), Math.sin(around)];
      const view: Vec3 = [out * (sx * c - sz * s), up, out * (sz * c + sx * s)];
      const light = atmosphere.sky(view, sun);
      // 표 칸이 덮는 입체각 × 위를 향한 면의 코사인
      const w = up * out * 2 * v * (2 * u + 0.5 / (WIDTH - 1));
      weight += w;
      for (let k = 0; k < 3; k++) {
        data[(j * WIDTH + i) * 4 + k] = light[k] * Math.PI;
        sky[k] += light[k] * Math.PI * w;
      }
    }
  }
  return { sun: atmosphere.toSun(0.2, sun[1]), sky: [sky[0] / weight, sky[1] / weight, sky[2] / weight] };
}

/** 하늘 표 읽기. 부르는 재질이 버퍼 자리 `skyTable`을 둔다. 지평선 아래는 지평선 색이다 */
export const SKY_TABLE_WGSL = /* wgsl */ `
fn skyCell(i: f32, j: f32) -> vec3f {
  return skyTableBuffer[u32(j) * ${WIDTH}u + u32(i)].rgb;
}

fn skyRadiance(dir: vec3f, sun: vec3f) -> vec3f {
  let flatDir = dir.xz / max(length(dir.xz), 1e-5);
  let flatSun = select(vec2f(1.0, 0.0), sun.xz / max(length(sun.xz), 1e-5), length(sun.xz) > 1e-5);
  let around = acos(clamp(dot(flatDir, flatSun), -1.0, 1.0));
  let elevation = asin(clamp(dir.y, 0.0, 1.0));
  let x = sqrt(around / 3.14159265) * ${WIDTH - 1}.0;
  let y = sqrt(elevation / 1.57079633) * ${HEIGHT - 1}.0;
  let i = min(floor(x), ${WIDTH - 2}.0);
  let j = min(floor(y), ${HEIGHT - 2}.0);
  let low = mix(skyCell(i, j), skyCell(i + 1.0, j), x - i);
  let high = mix(skyCell(i, j + 1.0), skyCell(i + 1.0, j + 1.0), x - i);
  return mix(low, high, y - j);
}
`;
