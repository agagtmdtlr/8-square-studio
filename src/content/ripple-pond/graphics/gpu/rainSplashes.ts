import { BufferUsage, ShaderStage, UniformBlock, UniformLayout, type BindGroupLayoutDesc, type ComputePipelineDesc, type GpuBuffer, type GpuContext } from '../../../../lib/gpu';
import type { FeatureFrame, RenderFeature } from '../../../../lib/render';
import type { FieldParticles } from '../../../../lib/particles';
import { BufferRef } from '../../../../lib/scene';

/** 빗줄기 파티클 수의 위쪽 한계 (슬롯 배치의 한 줄) */
export const MAX_RAIN = 232;
/** 한 줄이 몇 칸 시간 조각으로 돌아가는가, 그리고 조각 하나의 길이(초). 둘의 곱이 물결 하나가 남는 시간이다 */
export const SPLASH_GENERATIONS = 6;
export const SPLASH_SLOT_SECONDS = 0.3;
/** 물결 저장 버퍼의 칸 수 (칸마다 `vec4f`: 자리 x, 자리 z, 태어난 시각, 1) */
export const SPLASH_SLOTS = MAX_RAIN * SPLASH_GENERATIONS;

const LAYOUT = new UniformLayout('Splash', [
  { name: 'count', type: 'f32' },
  { name: 'clock', type: 'f32' },
  { name: 'generation', type: 'f32' },
  { name: 'surface', type: 'f32' },
]);

const GROUP: BindGroupLayoutDesc = [
  { kind: 'uniform', visibility: ShaderStage.COMPUTE },
  { kind: 'read-only-storage', visibility: ShaderStage.COMPUTE },
  { kind: 'storage', visibility: ShaderStage.COMPUTE },
];

const WGSL = /* wgsl */ `${LAYOUT.wgsl}

@group(0) @binding(0) var<uniform> splashData: Splash;
@group(0) @binding(1) var<storage, read> particles: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> splashes: array<vec4f>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(splashData.count)) {
    return;
  }
  let head = particles[id.x * 2u];
  let motion = particles[id.x * 2u + 1u];
  // 살아 있는 파티클이 물 높이 아래로 내려왔다: 이번 걸음에 다시 나므로 지금이 닿은 때다 (파티클마다 딱 한 번)
  if (motion.w > 0.0 && head.y <= splashData.surface) {
    let slot = id.x + u32(splashData.generation) * ${MAX_RAIN}u;
    splashes[slot] = vec4f(head.x, head.z, splashData.clock, 1.0);
  }
}
`;

const PIPELINE: ComputePipelineDesc = { label: 'rain splashes', code: WGSL, bindGroups: [GROUP] };

/**
 * 빗줄기 파티클이 물에 닿은 자리를 모으는 render 층 기능 (docs/content/ripplePond.md). `FieldParticles`의 상태 버퍼를 읽어
 * 닿은 파티클의 (x, z, 때)를 저장 버퍼 `splashes`에 쓰고, 못 재질이 이 버퍼를 읽어 그 자리에서 물결을 퍼뜨린다.
 * 파티클 걸음보다 먼저 돌아야 하므로 `FieldParticles`보다 먼저 켠다 (`RenderContext.enable`). 같은 프레임에 걸음이 없으면 돌지 않는다.
 */
export class RainSplashes implements RenderFeature {
  readonly name = 'rain-splashes';
  /** 재질에 꽂는 물결 버퍼의 이름표 */
  readonly splashes = new BufferRef('rain splashes');
  /** 재질과 같은 시계 (초) */
  clock = 0;
  /** 물 높이 (월드 y) */
  surface = 0;
  private gpu: GpuContext | null = null;
  private uniforms: GpuBuffer | null = null;
  private store: GpuBuffer | null = null;
  private group: GPUBindGroup | null = null;
  private groupKey = '';
  private block = new UniformBlock(LAYOUT);
  private seconds = 0;
  private started = false;

  constructor(
    private readonly buffers: Map<BufferRef, GpuBuffer>,
    private readonly particles: FieldParticles,
  ) {}

  /** `FieldParticles.advance`와 같은 시간을 넘긴다 */
  advance(seconds: number): void {
    this.seconds += seconds;
  }

  attach(gpu: GpuContext): void {
    this.gpu = gpu;
    this.uniforms = gpu.buffer(BufferUsage.UNIFORM, LAYOUT.size, 'rain splashes uniforms');
    this.store = gpu.buffer(BufferUsage.STORAGE, SPLASH_SLOTS * 16, 'rain splashes');
    this.buffers.set(this.splashes, this.store);
    this.block = new UniformBlock(LAYOUT);
    this.started = false;
  }

  beforeScene(frame: FeatureFrame): void {
    const { gpu, uniforms, store } = this;
    const state = this.buffers.get(this.particles.particles);
    if (!gpu || !uniforms || !store || !state) return;
    const pipeline = gpu.computePipelines.get(PIPELINE);
    if (!pipeline) return;
    // 파티클의 첫 걸음은 미리 흘리기(warmup)를 겸하니 그 프레임은 건너뛴다
    const steps = this.started ? (this.seconds > 0 ? 1 : 0) : 0;
    this.seconds = 0;
    this.started = true;
    if (steps === 0) return;
    const generation = Math.floor(this.clock / SPLASH_SLOT_SECONDS) % SPLASH_GENERATIONS;
    this.block.set('count', Math.min(this.particles.count, MAX_RAIN));
    this.block.set('clock', this.clock);
    this.block.set('generation', generation);
    this.block.set('surface', this.surface);
    this.block.flush(uniforms);
    const key = `${uniforms.id}#${uniforms.version}|${state.id}#${state.version}|${store.id}#${store.version}`;
    if (!this.group || this.groupKey !== key) {
      this.group = gpu.device.createBindGroup({
        label: 'rain splashes',
        layout: gpu.bindGroupLayouts.get(GROUP),
        entries: [uniforms, state, store].map((buffer, binding) => ({ binding, resource: { buffer: buffer.gpu } })),
      });
      this.groupKey = key;
    }
    const group = this.group;
    const workgroups = Math.ceil(Math.min(this.particles.count, MAX_RAIN) / 64);
    frame.graph.addPass({
      name: 'rain splashes',
      setup: (builder) => builder.sideEffect(),
      execute: (context) => {
        const pass = context.frame.beginComputePass('rain splashes');
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(workgroups);
        pass.end();
      },
    });
  }

  detach(): void {
    this.buffers.delete(this.splashes);
    this.uniforms?.destroy();
    this.store?.destroy();
    this.uniforms = this.store = this.group = null;
  }
}
