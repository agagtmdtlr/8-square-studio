import { BufferUsage, ShaderStage, UniformBlock, UniformLayout, type BindGroupLayoutDesc, type ComputePipelineDesc, type GpuBuffer, type GpuContext } from '../../../../lib/gpu';
import type { FeatureFrame, RenderFeature } from '../../../../lib/render';
import { BufferRef } from '../../../../lib/scene';
import { KEY } from '../../objects/layout';

/** 하늘 반구를 담은 네모 그림의 한 변. 가운데가 머리 위, 안쪽 원의 둘레가 지평선이다 */
export const CLOUD_MAP = 640;
/** 한 프레임에 그림의 몇 분의 1을 새로 그리는가 (4 × 4 칸에서 하나씩) */
export const CLOUD_SLICES = 16;
/** 구름 층의 밑과 꼭대기 (m) */
export const CLOUD_LAYER = { bottom: 320, top: 1050 } as const;

const LAYOUT = new UniformLayout('Clouds', [
  { name: 'clock', type: 'f32' },
  { name: 'slice', type: 'f32' },
  { name: 'frame', type: 'f32' },
  /** 1이면 그림 전체를 처음부터 그린다 */
  { name: 'fresh', type: 'f32' },
  { name: 'cover', type: 'f32' },
  { name: 'dark', type: 'f32' },
]);

const GROUP: BindGroupLayoutDesc = [
  { kind: 'uniform', visibility: ShaderStage.COMPUTE },
  { kind: 'storage', visibility: ShaderStage.COMPUTE },
];

const WGSL = /* wgsl */ `${LAYOUT.wgsl}

@group(0) @binding(0) var<uniform> cloudData: Clouds;
@group(0) @binding(1) var<storage, read_write> sky: array<vec4f>;

const KEY = normalize(vec3f(${KEY.join(', ')}));
const BOTTOM = ${CLOUD_LAYER.bottom}.0;
const TOP = ${CLOUD_LAYER.top}.0;

fn lattice(p: vec3i) -> f32 {
  var h = (bitcast<u32>(p.x) * 374761393u) ^ (bitcast<u32>(p.y) * 668265263u) ^ (bitcast<u32>(p.z) * 1274126177u);
  h = (h ^ (h >> 13u)) * 1103515245u;
  return f32((h ^ (h >> 16u)) & 0xffffu) / 65535.0;
}
fn cloudNoise(x: vec3f) -> f32 {
  let i = vec3i(floor(x));
  let t = fract(x);
  let f = t * t * (3.0 - 2.0 * t);
  let a = mix(mix(lattice(i), lattice(i + vec3i(1, 0, 0)), f.x), mix(lattice(i + vec3i(0, 1, 0)), lattice(i + vec3i(1, 1, 0)), f.x), f.y);
  let b = mix(mix(lattice(i + vec3i(0, 0, 1)), lattice(i + vec3i(1, 0, 1)), f.x), mix(lattice(i + vec3i(0, 1, 1)), lattice(i + vec3i(1, 1, 1)), f.x), f.y);
  return mix(a, b, f.z);
}

/// 그 자리의 물방울의 짙기 (0~1). \`fine\`이면 가장자리를 잘게 깎는다
fn density(p: vec3f, fine: bool) -> f32 {
  // 구름의 밑면은 고르지 않고 군데군데 늘어진다
  let sag = cloudNoise(vec3f(p.x / 420.0, 3.0, p.z / 420.0));
  let h = (p.y - BOTTOM) / (TOP - BOTTOM) - 0.2 * sag;
  if (h <= 0.0 || h >= 1.0) { return 0.0; }
  let q = p / 540.0;
  let shape = 0.6 * cloudNoise(q) + 0.28 * cloudNoise(q * 2.3 + 5.0) + 0.12 * cloudNoise(q * 5.1 + 11.0);
  var d = shape - mix(0.64, 0.16, cloudData.cover) - 0.26 * h * h;
  if (d <= 0.0) { return 0.0; }
  if (fine) { // 뭉게뭉게 부푼 결: 잡음을 접어 둥근 덩이와 가는 골을 낸다
    d -= 0.2 * abs(2.0 * cloudNoise(p / 135.0 + 3.0) - 1.0) + 0.09 * abs(2.0 * cloudNoise(p / 46.0) - 1.0); }
  return clamp(d * 8.0, 0.0, 1.0) * smoothstep(0.0, 0.1, h);
}

@compute @workgroup_size(8, 8)
fn clouds(@builtin(global_invocation_id) id: vec3u) {
  var cell = id.xy;
  if (cloudData.fresh < 0.5) {
    let slice = u32(cloudData.slice);
    cell = id.xy * 4u + vec2u(slice % 4u, slice / 4u);
  }
  if (any(cell >= vec2u(${CLOUD_MAP}u))) { return; }
  let q = (vec2f(cell) + 0.5) / ${CLOUD_MAP}.0 * 2.0 - 1.0;
  let r2 = dot(q, q);
  if (r2 > 1.03) { return; }
  let d = vec3f(2.0 * q.x, 1.0 - r2, 2.0 * q.y) / (1.0 + r2);

  // 땅이 둥글어 지평선의 구름도 끝이 있다
  let up = max(d.y, 0.0) + 0.07;
  let near = BOTTOM / up;
  let far = TOP / up;
  let steps = 34;
  let stride = (far - near) / f32(steps);
  let jitter = fract(lattice(vec3i(vec2i(cell), 7)) + cloudData.frame * 0.61803399);
  let wind = vec3f(cloudData.clock * 5.0, 0.0, cloudData.clock * 2.2);
  var seen = vec3f(0.0);
  var through = 1.0;
  for (var i = 0; i < steps && through > 0.02; i++) {
    let t = near + (f32(i) + jitter) * stride;
    let p = vec3f(d.x * t, t * up, d.z * t) + wind;
    let dense = density(p, true);
    if (dense <= 0.0) { continue; }
    // 해 쪽으로 점점 크게 걸으며 지나온 구름의 두께를 잰다
    var thick = 0.0;
    var reach = 45.0;
    for (var k = 0; k < 4; k++) {
      thick += density(p + KEY * reach, false) * reach * 0.8;
      reach *= 1.9;
    }
    // 여러 번 튕긴 빛은 덜 줄어든다
    let sun = exp(-thick * 0.01) * 0.85 + exp(-thick * 0.0024) * 0.36;
    let high = (p.y - BOTTOM) / (TOP - BOTTOM);
    let light = vec3f(0.9, 0.98, 1.0) * sun * sun * 0.72 + mix(vec3f(0.07, 0.085, 0.1), vec3f(0.25, 0.3, 0.325), high) * mix(1.5, 0.7, cloudData.dark * 0.5);
    let pass_ = exp(-dense * stride * 0.0085 * cloudData.dark);
    // 먼 구름은 빗속에 흐려진다
    let veil = 1.0 - exp(-t / 7000.0);
    seen += through * (1.0 - pass_) * mix(light, vec3f(0.36, 0.42, 0.44), veil);
    through *= pass_;
  }
  let at = cell.y * ${CLOUD_MAP}u + cell.x;
  // 걸음의 어긋남이 여러 바퀴에 걸쳐 고르게 섞인다
  sky[at] = mix(sky[at], vec4f(seen, through), select(0.3, 1.0, cloudData.fresh > 0.5));
}
`;
const PIPELINE: ComputePipelineDesc = { label: 'rain clouds', code: WGSL, entry: 'clouds', bindGroups: [GROUP] };

/** 하늘 재질이 구름 그림을 읽는 식. `cloudsBuffer`에 꽂힌 그림에서 이웃 네 칸을 섞는다 */
export const CLOUD_LOOKUP = /* wgsl */ `
/// 하늘 쪽 \`d\`의 구름: 빛깔과, 뒤가 비쳐 보이는 몫
fn cloudAt(d: vec3f) -> vec4f {
  let at = (d.xz / (1.0 + max(d.y, 0.0)) * 0.5 + 0.5) * ${CLOUD_MAP}.0 - 0.5;
  let i = vec2i(floor(at));
  let t = at - floor(at);
  var out = vec4f(0.0);
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    let c = clamp(i + o, vec2i(0), vec2i(${CLOUD_MAP - 1}));
    let w = mix(1.0 - t, t, vec2f(o));
    out += cloudsBuffer[c.y * ${CLOUD_MAP} + c.x] * w.x * w.y;
  }
  return out;
}
`;

/**
 * 볼류메트릭 비구름 (docs/content/ripplePond.md "하늘과 담 너머"). 구름은 아주 멀어 카메라가 안뜰을 걸어도 모습이 같으므로,
 * 화면 픽셀마다가 아니라 하늘 반구를 담은 그림 한 장에 광선을 쏜다. 프레임마다 16분의 1씩 새로 그려 화면이 커도 비용이 같다.
 */
export class RainClouds implements RenderFeature {
  readonly name = 'rain-clouds';
  readonly map = new BufferRef('rain cloud map');
  /** 콘텐츠 시계 (초)와 구름이 흐르는 빠르기를 곱한 값 */
  clock = 0;
  cover = 0.6;
  dark = 1;
  private gpu: GpuContext | null = null;
  private uniforms: GpuBuffer | null = null;
  private store: GpuBuffer | null = null;
  private group: GPUBindGroup | null = null;
  private block = new UniformBlock(LAYOUT);
  private frame = 0;

  constructor(private readonly buffers: Map<BufferRef, GpuBuffer>) {}

  attach(gpu: GpuContext): void {
    this.gpu = gpu;
    this.uniforms = gpu.buffer(BufferUsage.UNIFORM, LAYOUT.size, 'rain clouds uniforms');
    this.store = gpu.buffer(BufferUsage.STORAGE, CLOUD_MAP * CLOUD_MAP * 16, 'rain cloud map');
    this.buffers.set(this.map, this.store);
    this.block = new UniformBlock(LAYOUT);
    this.group = null;
    this.frame = 0;
  }

  beforeScene({ graph }: FeatureFrame): void {
    const { gpu, uniforms, store } = this;
    if (!gpu || !uniforms || !store) return;
    const pipeline = gpu.computePipelines.get(PIPELINE);
    if (!pipeline) return;
    const fresh = this.frame === 0;
    this.block.set('clock', this.clock);
    // 이웃한 칸이 잇따라 그려지지 않게 건너뛰며 돈다
    this.block.set('slice', (this.frame * 7) % CLOUD_SLICES);
    this.block.set('frame', Math.floor(this.frame / CLOUD_SLICES) % 1024);
    this.block.set('fresh', fresh ? 1 : 0);
    this.block.set('cover', this.cover);
    this.block.set('dark', this.dark);
    this.block.flush(uniforms);
    this.frame++;
    this.group ??= gpu.device.createBindGroup({
      label: 'rain clouds',
      layout: gpu.bindGroupLayouts.get(GROUP),
      entries: [uniforms, store].map((buffer, binding) => ({ binding, resource: { buffer: buffer.gpu } })),
    });
    const group = this.group;
    const side = Math.ceil(CLOUD_MAP / (fresh ? 8 : 32));
    graph.addPass({
      name: 'rain clouds',
      setup: (builder) => builder.sideEffect(),
      execute: (context) => {
        const pass = context.frame.beginComputePass('rain clouds');
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(side, side);
        pass.end();
      },
    });
  }

  detach(): void {
    this.buffers.delete(this.map);
    this.uniforms?.destroy();
    this.store?.destroy();
    this.uniforms = this.store = null;
    this.group = null;
  }
}
