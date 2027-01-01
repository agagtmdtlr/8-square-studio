import { BufferUsage, ShaderStage, UniformBlock, UniformLayout, type BindGroupLayoutDesc, type ComputePipelineDesc, type GpuBuffer, type GpuContext } from '../../../../lib/gpu';
import type { FeatureFrame, RenderFeature } from '../../../../lib/render';
import type { FieldParticles } from '../../../../lib/particles';
import { BufferRef } from '../../../../lib/scene';
import { WALL } from '../../objects/layout';

/** 빗줄기 파티클 수의 위쪽 한계 (슬롯 배치의 한 줄) */
export const MAX_RAIN = 232;
/** 한 줄이 몇 칸 시간 조각으로 돌아가는가, 그리고 조각 하나의 길이(초). 둘의 곱이 물결 하나가 남는 시간이다 */
export const SPLASH_GENERATIONS = 6;
export const SPLASH_SLOT_SECONDS = 0.3;
/** 물결 저장 버퍼의 칸 수 (칸마다 `vec4f`: 자리 x, 자리 z, 태어난 시각, 1) */
export const SPLASH_SLOTS = MAX_RAIN * SPLASH_GENERATIONS;

/** 안뜰을 나눈 1m 칸과 칸마다 적는 물결 수. 픽셀은 제 칸에 닿는 물결만 본다 */
export const NEARBY_COLUMNS = Math.ceil(WALL.maxX - WALL.minX);
export const NEARBY_ROWS = Math.ceil(WALL.maxZ - WALL.minZ);
export const NEARBY_STRIDE = 128;

const LAYOUT = new UniformLayout('Splash', [
  { name: 'count', type: 'f32' },
  { name: 'clock', type: 'f32' },
  { name: 'generation', type: 'f32' },
  { name: 'surface', type: 'f32' },
  { name: 'reach', type: 'f32' },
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

/** 칸마다 지금 닿아 있는 물결을 추린다. 빈 자리의 w = 0이 끝이다 */
const SORT_WGSL = /* wgsl */ `${LAYOUT.wgsl}

@group(0) @binding(0) var<uniform> splashData: Splash;
@group(0) @binding(1) var<storage, read> splashes: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> nearby: array<vec4f>;

@compute @workgroup_size(64)
fn sortNearby(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= ${NEARBY_COLUMNS * NEARBY_ROWS}u) {
    return;
  }
  let low = vec2f(f32(id.x % ${NEARBY_COLUMNS}u) + ${WALL.minX.toFixed(1)}, f32(id.x / ${NEARBY_COLUMNS}u) + ${WALL.minZ.toFixed(1)});
  var used = 0u;
  for (var i = 0u; i < ${SPLASH_SLOTS}u && used < ${NEARBY_STRIDE - 1}u; i++) {
    let s = splashes[i];
    let age = splashData.clock - s.z;
    if (s.w < 0.5 || age < 0.0 || age > 2.5) { continue; }
    // 가장 빠르고 큰 고리(크기 1.35)의 맨 앞
    let front = min(age * 0.62, 1.5) * splashData.reach;
    let gap = s.xy - clamp(s.xy, low, low + 1.0);
    if (dot(gap, gap) > front * front) { continue; }
    nearby[id.x * ${NEARBY_STRIDE}u + used] = s;
    used++;
  }
  nearby[id.x * ${NEARBY_STRIDE}u + used] = vec4f(0.0);
}
`;
const SORT_PIPELINE: ComputePipelineDesc = { label: 'rain splashes nearby', code: SORT_WGSL, entry: 'sortNearby', bindGroups: [GROUP] };

/**
 * 빗줄기 파티클이 물에 닿은 자리를 모으는 render 층 기능 (docs/content/ripplePond.md). `FieldParticles`의 상태 버퍼를 읽어
 * 닿은 파티클의 (x, z, 때)를 저장 버퍼에 쓰고, 이어서 1m 칸마다 닿아 있는 물결만 `nearby`에 추린다. 못과 바닥의 재질이 이 버퍼를 읽어 그 자리에서 물결을 퍼뜨린다.
 * 파티클 걸음보다 먼저 돌아야 하므로 `FieldParticles`보다 먼저 켠다 (`RenderContext.enable`). 같은 프레임에 걸음이 없으면 돌지 않는다.
 */
export class RainSplashes implements RenderFeature {
  readonly name = 'rain-splashes';
  /** 재질에 꽂는, 칸마다 추린 물결 버퍼의 이름표 */
  readonly nearby = new BufferRef('rain splashes nearby');
  /** 고리가 퍼지는 거리 (재질의 `reach`와 같아야 한다) */
  reach = 1;
  /** 재질과 같은 시계 (초) */
  clock = 0;
  /** 물 높이 (월드 y) */
  surface = 0;
  private gpu: GpuContext | null = null;
  private uniforms: GpuBuffer | null = null;
  private store: GpuBuffer | null = null;
  private cells: GpuBuffer | null = null;
  private groups: GPUBindGroup[] = [];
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
    this.cells = gpu.buffer(BufferUsage.STORAGE, NEARBY_COLUMNS * NEARBY_ROWS * NEARBY_STRIDE * 16, 'rain splashes nearby');
    this.buffers.set(this.nearby, this.cells);
    this.groupKey = '';
    this.block = new UniformBlock(LAYOUT);
    this.started = false;
  }

  beforeScene(frame: FeatureFrame): void {
    const { gpu, uniforms, store, cells } = this;
    const state = this.buffers.get(this.particles.particles);
    if (!gpu || !uniforms || !store || !cells || !state) return;
    const pipeline = gpu.computePipelines.get(PIPELINE);
    const sort = gpu.computePipelines.get(SORT_PIPELINE);
    if (!pipeline || !sort) return;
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
    this.block.set('reach', this.reach);
    this.block.flush(uniforms);
    const key = `${uniforms.id}#${uniforms.version}|${state.id}#${state.version}|${store.id}#${store.version}|${cells.id}#${cells.version}`;
    if (this.groupKey !== key) {
      this.groups = [[uniforms, state, store], [uniforms, store, cells]].map((buffers) =>
        gpu.device.createBindGroup({
          label: 'rain splashes',
          layout: gpu.bindGroupLayouts.get(GROUP),
          entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer: buffer.gpu } })),
        }),
      );
      this.groupKey = key;
    }
    const [collect, pick] = this.groups;
    const workgroups = Math.ceil(Math.min(this.particles.count, MAX_RAIN) / 64);
    frame.graph.addPass({
      name: 'rain splashes',
      setup: (builder) => builder.sideEffect(),
      execute: (context) => {
        const pass = context.frame.beginComputePass('rain splashes');
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, collect);
        pass.dispatchWorkgroups(workgroups);
        pass.setPipeline(sort);
        pass.setBindGroup(0, pick);
        pass.dispatchWorkgroups(Math.ceil((NEARBY_COLUMNS * NEARBY_ROWS) / 64));
        pass.end();
      },
    });
  }

  detach(): void {
    this.buffers.delete(this.nearby);
    this.uniforms?.destroy();
    this.store?.destroy();
    this.cells?.destroy();
    this.uniforms = this.store = this.cells = null;
    this.groups = [];
  }
}
