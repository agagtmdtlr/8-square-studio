import { BufferUsage, ShaderStage, UniformBlock, UniformLayout, type BindGroupLayoutDesc, type ComputePipelineDesc, type GpuBuffer, type GpuContext } from '../../../../lib/gpu';
import type { FeatureFrame, RenderFeature } from '../../../../lib/render';
import type { FieldParticles } from '../../../../lib/particles';
import { BufferRef } from '../../../../lib/scene';
import { DRIP_RATE, landing, YARD_SPOUTS } from '../../objects/eaves';
import { WALL } from '../../objects/layout';

/** 빗줄기 파티클 수의 위쪽 한계 (슬롯 배치의 한 줄) */
export const MAX_RAIN = 340;
/** 파티클 하나가 남길 수 있는 물결 수. 낮은 데서 다시 난 파티클은 곧바로 또 닿으므로 넉넉히 둔다 */
export const SPLASHES_EACH = 12;
/** 물결이 남는 가장 긴 시간(초): `rwSplashes`의 `life`가 크기 1.35일 때 */
export const SPLASH_SECONDS = 1.2 + 0.9 * 1.35;
/** 물결 저장 버퍼의 칸 수 (칸마다 `vec4f`: 자리 x, 자리 z, 태어난 시각, 1) */
export const SPLASH_SLOTS = MAX_RAIN * SPLASHES_EACH;

/** 안뜰을 나눈 1m 칸과 칸마다 적는 물결 수. 픽셀은 제 칸에 닿는 물결만 본다 */
export const NEARBY_COLUMNS = Math.ceil(WALL.maxX - WALL.minX);
export const NEARBY_ROWS = Math.ceil(WALL.maxZ - WALL.minZ);
export const NEARBY_STRIDE = 128;
/** 낙숫물 하나가 남긴 물결 가운데 아직 살아 있을 수 있는 수 */
export const DRIPS_ALIVE = Math.ceil(SPLASH_SECONDS * DRIP_RATE);

const LAYOUT = new UniformLayout('Splash', [
  { name: 'count', type: 'f32' },
  { name: 'clock', type: 'f32' },
  { name: 'surface', type: 'f32' },
  { name: 'reach', type: 'f32' },
  { name: 'drips', type: 'f32' },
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
    // 제 칸들 가운데 다 사라진 물결의 자리에만 쓴다. 모두 퍼지는 중이면 이번 물결을 거른다 (퍼지던 물결이 갑자기 사라지지 않게)
    for (var g = 0u; g < ${SPLASHES_EACH}u; g++) {
      let slot = id.x + g * ${MAX_RAIN}u;
      let old = splashes[slot];
      if (old.w > 0.5 && splashData.clock - old.z < ${SPLASH_SECONDS}) { continue; }
      splashes[slot] = vec4f(head.x, head.z, splashData.clock, 1.0);
      break;
    }
  }
}
`;

const PIPELINE: ComputePipelineDesc = { label: 'rain splashes', code: WGSL, bindGroups: [GROUP] };

/** 칸마다 지금 닿아 있는 물결을 추린다. 빈 자리의 w = 0이 끝이다 */
const SORT_WGSL = /* wgsl */ `${LAYOUT.wgsl}
/// 낙숫물이 닿는 자리 (x, z)와 떨어지는 시간, 제 박자
const SPOUTS = array<vec4f, ${YARD_SPOUTS.length}>(${YARD_SPOUTS.map((s) => `vec4f(${[...landing(s), s.fall, s.phase].map((v) => v.toFixed(4)).join(', ')})`).join(', ')});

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
    if (s.w < 0.5 || age < 0.0 || age > ${SPLASH_SECONDS}) { continue; }
    // 가장 빠르고 큰 고리(크기 1.35)의 맨 앞
    let front = min(age * 0.62, 1.5) * splashData.reach;
    let gap = s.xy - clamp(s.xy, low, low + 1.0);
    if (dot(gap, gap) > front * front) { continue; }
    nearby[id.x * ${NEARBY_STRIDE}u + used] = s;
    used++;
  }
  // 처마의 낙숫물은 시계로 정해진 때에 떨어지므로 저장하지 않고 여기서 셈한다
  for (var i = 0u; i < ${YARD_SPOUTS.length}u && splashData.drips > 0.0; i++) {
    let spout = SPOUTS[i];
    let beat = floor((splashData.clock - spout.z) * ${DRIP_RATE.toFixed(2)} + spout.w);
    for (var k = 0u; k < ${DRIPS_ALIVE}u && used < ${NEARBY_STRIDE - 1}u; k++) {
      let n = beat - f32(k);
      let born = (n - spout.w) / ${DRIP_RATE.toFixed(2)} + spout.z;
      let age = splashData.clock - born;
      // 떨어질 때마다 자리가 조금 어긋난다
      let at = spout.xy + (fract(sin(vec2f(n * 12.9898 + spout.w * 78.2, n * 39.346 + spout.w * 11.1)) * 437.585) - 0.5) * 0.07;
      if (n < 0.0 || age < 0.0 || age > ${SPLASH_SECONDS}) { continue; }
      let wave = min(age * 0.62, 1.5) * splashData.reach;
      let gap = at - clamp(at, low, low + 1.0);
      if (dot(gap, gap) > wave * wave) { continue; }
      nearby[id.x * ${NEARBY_STRIDE}u + used] = vec4f(at, born, 1.0);
      used++;
    }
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
  /** 처마에서 떨어지는 물의 양 (0이면 낙숫물의 물결이 없다) */
  drips = 1;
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
    this.block.set('count', Math.min(this.particles.count, MAX_RAIN));
    this.block.set('clock', this.clock);
    this.block.set('surface', this.surface);
    this.block.set('reach', this.reach);
    this.block.set('drips', this.drips);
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
